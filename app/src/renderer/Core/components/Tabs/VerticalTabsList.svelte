<script lang="ts">
  import { useTabs, type TabItem } from '@deta/services/tabs'
  import { useBrowser } from '@deta/services/browser'
  import { matchesCollectionLinkTab } from '@deta/services/views'
  import type {
    SurfCollection,
    SurfCollectionItem,
    SurfCollectionsMutation,
    SurfCollectionsMutationResult,
    SurfCollectionsSnapshot
  } from '@deta/services/ipc'
  import VerticalPinnedTab from './VerticalPinnedTab.svelte'
  import VerticalUnpinnedTab from './VerticalUnpinnedTab.svelte'
  import SidebarCollectionsTree from './SidebarCollectionsTree.svelte'
  import WorkspaceSwitcher from './WorkspaceSwitcher.svelte'
  import { workspacesStore, isTabInActiveWorkspace } from '../../stores/workspaces'
  import {
    tabGroupsStore,
    createTabGroup,
    renameTabGroup,
    toggleTabGroup,
    deleteTabGroup,
    moveTabToGroup,
    type TabGroup
  } from '../../stores/tabGroups'
  import { tabArchiveStore, setArchiveMinutes, restoreArchivedTabs } from '../../stores/tabArchive'
  import {
    splitViewStore,
    getSplitGroups,
    addSplitTab,
    dissolveSplitGroup,
    type SplitGroup
  } from '../../stores/splitView'
  import { fromStore } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { ARCHIVE_MINUTES, normalizeArchiveMinutes } from '../../stores/tabArchiveModel'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)
  import { isMac, useDebounce } from '@deta/utils'
  import {
    calculateVerticalTabLayout,
    measureContainerHeight,
    needsVerticalScrolling
  } from './TabsList/verticalTabsLayout.svelte'
  import type { VerticalLayoutCalculation } from './types'
  import { onMount, onDestroy, tick } from 'svelte'
  import { SURF_PREFS_RESTORED, SIDEBAR_WIDTH_KEY } from '../../stores/cloudPreferencesRestore'
  import { HTMLAxisDragZone, HTMLDragZone } from '@deta/dragcula'
  import { createTabsDragAndDrop, cleanupDropIndicators } from './TabsList/dnd.svelte'
  import {
    ensureCollectionExpanded,
    loadSidebarUiState,
    saveSidebarUiState,
    toggleCollectionExpanded,
    type PinnedGridColumns,
    type SidebarUiState
  } from './sidebarCollectionsTree'

  let { floating = false }: { floating?: boolean } = $props()

  const WIDTH_STORAGE_KEY = SIDEBAR_WIDTH_KEY
  const PINNED_COLUMN_OPTIONS: readonly PinnedGridColumns[] = [4, 5, 6]

  const tabsService = useTabs()
  const browser = useBrowser()

  type FooterBookmarksApi = {
    surfCollectionsGet?: () => Promise<SurfCollectionsSnapshot>
    surfCollectionsMutate?: (
      input: SurfCollectionsMutation
    ) => Promise<SurfCollectionsMutationResult>
    onSurfCollectionsChanged?: (cb: (snapshot: SurfCollectionsSnapshot) => void) => () => void
  }

  let containerElement: HTMLDivElement
  let scrollContainerElement: HTMLDivElement
  let localFooterElement: HTMLDivElement | undefined = $state()
  let filterInputElement: HTMLInputElement | undefined = $state()
  const footerTools = [
    { id: 'bookmarks', icon: 'M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z' },
    { id: 'profiles', icon: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M4 21a8 7 0 0 1 16 0' },
    { id: 'archive', icon: 'M3 4h18v5H3z M5 9v11h14V9 M10 13h4' }
  ] as const
  const footerToolLabel = (id: (typeof footerTools)[number]['id']) => {
    switch (id) {
      case 'bookmarks':
        return L('Yer İmleri', 'Bookmarks')
      case 'profiles':
        return L('Profiller', 'Profiles')
      case 'archive':
        return L('Arşiv', 'Archive')
    }
  }
  let panel = $state<(typeof footerTools)[number]['id'] | null>(null)
  let footerCollections = $state<SurfCollection[]>([])
  let footerBookmarkItems = $state<SurfCollectionItem[]>([])
  let footerExpandedFolderId = $state<string | null>(null)
  let containerHeight = $state(0)
  let layoutCalculation = $state<VerticalLayoutCalculation | null>(null)
  let isResizing = $state(false)
  let needsScrolling = $state(false)

  // Persisted sidebar width
  const storedWidth = Number(localStorage.getItem(WIDTH_STORAGE_KEY) || '276')
  const initialWidth = Number.isFinite(storedWidth)
    ? Math.max(220, Math.min(420, storedWidth))
    : 276
  let isResizingWidth = $state(false)
  let targetTabsWidth = $state(initialWidth)
  let tabsWidth = $state(initialWidth)
  let raf: number | null = null

  // UI-only expand/collapse & pinned grid density state
  let uiState = $state<SidebarUiState>(loadSidebarUiState(globalThis.localStorage))
  let sidebarFilter = $state('')
  let pinZoneNativeDragOver = $state(false)

  // Inline rename state for pinned tabs
  let renamingPinnedTabId = $state<string | null>(null)
  let renamingPinnedTitle = $state('')
  let savingTabsToCollection = $state(false)
  let savedTabsBanner = $state('')
  // Arc's "Clear": closes every unpinned tab of this workspace, with a short undo window.
  let clearedTabCount = $state(0)
  let clearedTimer: ReturnType<typeof setTimeout> | null = null

  async function handleClearOpenTabs() {
    const ids = allUnpinnedTabs.map((t) => t.id)
    if (ids.length === 0) return
    // Closed last to first, so undo (which reopens the most recent first) restores the order.
    for (const id of [...ids].reverse()) await tabsService.delete(id, true)
    clearedTabCount = ids.length
    if (clearedTimer) clearTimeout(clearedTimer)
    clearedTimer = setTimeout(() => {
      clearedTabCount = 0
    }, 8000)
  }

  async function handleUndoClear() {
    const count = clearedTabCount
    clearedTabCount = 0
    if (clearedTimer) clearTimeout(clearedTimer)
    for (let i = 0; i < count; i++) await tabsService.reopenLastClosed()
  }

  async function handleSaveAllOpenTabsToCollection() {
    if (savingTabsToCollection) return
    const webTabs = allUnpinnedTabs
      .map((t) => ({
        url: t.view?.urlValue ?? '',
        title: t.customTitle || t.view?.titleValue || ''
      }))
      .filter((t) => /^https?:\/\//i.test(t.url))
    if (webTabs.length === 0) return

    savingTabsToCollection = true
    try {
      const stamp = new Date().toLocaleString(langState.current === 'en' ? 'en-US' : 'tr-TR', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit'
      })
      const res = await window.api.saveTabsToCollection(
        L(`Açık Sekmeler (${stamp})`, `Open Tabs (${stamp})`),
        webTabs
      )
      if (res?.linksAdded > 0) {
        savedTabsBanner = L(`${res.linksAdded} sekme kaydedildi`, `${res.linksAdded} tabs saved`)
        setTimeout(() => {
          savedTabsBanner = ''
        }, 2800)
      }
    } finally {
      savingTabsToCollection = false
    }
  }

  const dnd = createTabsDragAndDrop(
    tabsService,
    (tab) =>
      isTabInActiveWorkspace($workspacesStore, tab.id, tab.pinned) &&
      (tab.pinned ||
        (!$tabArchiveStore.ids.includes(tab.id) &&
          !groupForTab(tab.id) &&
          !splitGroupedUnpinnedIds.has(tab.id) &&
          matchesTabFilter(tab)))
  )

  const persistUiState = (next: SidebarUiState) => {
    uiState = next
    saveSidebarUiState(next, globalThis.localStorage)
  }

  const focusOnMount = (el: HTMLInputElement) => {
    requestAnimationFrame(() => {
      el.focus()
      el.select()
    })
  }

  const expandedCollectionSet = $derived(new Set(uiState.expandedCollectionIds))
  const normalizedSidebarFilter = $derived(sidebarFilter.trim().toLocaleLowerCase('tr'))
  const matchesTabFilter = (tab: (typeof tabsService.tabs)[number]) => {
    if (!normalizedSidebarFilter) return true
    const custom = (tab.customTitle ?? '').toLocaleLowerCase('tr')
    const title = (tab.view?.titleValue ?? '').toLocaleLowerCase('tr')
    const url = (tab.view?.urlValue ?? '').toLocaleLowerCase('tr')
    return (
      custom.includes(normalizedSidebarFilter) ||
      title.includes(normalizedSidebarFilter) ||
      url.includes(normalizedSidebarFilter)
    )
  }

  const allPinnedTabs = $derived(tabsService.tabs.filter((t) => t.pinned))
  // Workspaces: unpinned tabs are listed only in the workspace they belong to.
  const workspaceUnpinnedTabs = $derived(
    tabsService.tabs.filter(
      (t) => !t.pinned && isTabInActiveWorkspace($workspacesStore, t.id, false)
    )
  )
  const archivedTabs = $derived(
    workspaceUnpinnedTabs.filter(
      (t) => $tabArchiveStore.ids.includes(t.id) && t.id !== tabsService.activeTab?.id
    )
  )
  const allUnpinnedTabs = $derived(
    workspaceUnpinnedTabs.filter(
      (t) => !$tabArchiveStore.ids.includes(t.id) || t.id === tabsService.activeTab?.id
    )
  )
  let archiveError = $state('')
  function restoreTab(tab: TabItem) {
    if (!restoreArchivedTabs([tab.id])) {
      archiveError = L('Arşiv kaydı güncellenemedi.', 'Could not update archive.')
      return
    }
    archiveError = ''
    void tabsService.setActiveTab(tab.id, true)
  }
  const pinnedTabs = $derived(allPinnedTabs.filter(matchesTabFilter))
  const unpinnedTabs = $derived(allUnpinnedTabs.filter(matchesTabFilter))
  const workspaceGroups = $derived(
    $tabGroupsStore.groups.filter((g) => g.workspaceId === $workspacesStore.activeWorkspaceId)
  )
  const groupForTab = (id: string) => workspaceGroups.find((g) => g.tabIds.includes(id))
  const splitView = fromStore(splitViewStore)
  const workspaceSplitGroups = $derived.by(() => {
    const groups = getSplitGroups(splitView.current)
    return groups
      .map((group) => ({
        group,
        tabs: group.tabIds
          .map(
            (id) => unpinnedTabs.find((t) => t.id === id) ?? allPinnedTabs.find((t) => t.id === id)
          )
          .filter((t): t is TabItem => t !== undefined)
      }))
      .filter((entry) => entry.tabs.length >= 2)
  })
  const splitGroupedUnpinnedIds = $derived(
    new Set(
      workspaceSplitGroups.flatMap((entry) => entry.tabs.filter((t) => !t.pinned).map((t) => t.id))
    )
  )
  const looseTabs = $derived(
    unpinnedTabs.filter((t) => !groupForTab(t.id) && !splitGroupedUnpinnedIds.has(t.id))
  )
  let dragSplitGroupId = $state<string | null>(null)

  function splitGroupDragOver(e: DragEvent, group: SplitGroup) {
    if (!e.dataTransfer?.types.includes('application/x-nitorel-tab-id')) return
    if (group.tabIds.length >= 4) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'move'
    dragSplitGroupId = group.id
  }

  function splitGroupDrop(e: DragEvent, group: SplitGroup) {
    dragSplitGroupId = null
    const id = e.dataTransfer?.getData('application/x-nitorel-tab-id')
    if (!id || group.tabIds.includes(id) || group.tabIds.length >= 4) return
    const tab = tabsService.tabs.find((t) => t.id === id)
    if (!tab) return
    e.preventDefault()
    e.stopPropagation()
    restoreArchivedTabs([tab.id])
    tabsService.activateTab(tab.id)
    addSplitTab(group.tabIds[0], tab.id, 'bottom-right')
  }
  let editingGroup = $state<string | null>(null)
  let groupName = $state('')
  let dragGroup = $state<string | null>(null)
  let groupError = $state('')

  function startGroupEdit(group?: TabGroup) {
    editingGroup = group?.id ?? 'new'
    groupName = group?.name ?? ''
    groupError = ''
  }

  function submitGroup(e: SubmitEvent) {
    e.preventDefault()
    if (!groupName.trim()) return
    const ok =
      editingGroup === 'new'
        ? createTabGroup($workspacesStore.activeWorkspaceId, groupName)
        : !!editingGroup && renameTabGroup(editingGroup, groupName)
    if (ok) editingGroup = null
    else groupError = L('Klasör kaydedilemedi.', 'Could not save folder.')
  }

  function groupDragOver(e: DragEvent, target: string) {
    if (!e.dataTransfer?.types.includes('application/x-nitorel-tab-id')) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'move'
    dragGroup = target
  }

  function groupDrop(e: DragEvent, target: string | null) {
    dragGroup = null
    const id = e.dataTransfer?.getData('application/x-nitorel-tab-id')
    const tab = allUnpinnedTabs.find((t) => t.id === id)
    if (!tab) return
    e.preventDefault()
    e.stopPropagation()
    moveTabToGroup(tab.id, target, $workspacesStore.activeWorkspaceId)
  }

  function groupTabs(group: TabGroup) {
    return unpinnedTabs.filter((t) => group.tabIds.includes(t.id))
  }
  const activeUrl = $derived(tabsService.activeTab?.view?.urlValue ?? '')
  const activeTitle = $derived(
    tabsService.activeTab?.customTitle || tabsService.activeTab?.view?.titleValue || ''
  )
  const footerRootLinks = $derived(footerBookmarkItems.filter((it) => !it.collectionId))
  const footerTopFolders = $derived(footerCollections.filter((c) => !c.parentId))
  const canPinActiveTab = $derived(Boolean(tabsService.activeTab && !tabsService.activeTab.pinned))

  const handleNewTab = () => {
    tabsService.openNewTabPage()
  }

  const handlePinActiveTab = async () => {
    const active = tabsService.activeTab
    if (active && !active.pinned) {
      await active.pin()
      const pinnedCount = tabsService.tabs.filter((t) => t.pinned).length
      await tabsService.reorderTab(active.id, Math.max(0, pinnedCount - 1))
      return
    }
    tabsService.openNewTabPage()
  }

  const handleReorderPinned = async (sourceTabId: string, targetTabId: string) => {
    const pinnedList = tabsService.tabs.filter((t) => t.pinned)
    const sourceTab = pinnedList.find((t) => t.id === sourceTabId)
    const targetFullIndex = tabsService.tabs.findIndex((t) => t.id === targetTabId && t.pinned)
    if (!sourceTab || targetFullIndex === -1) return
    await tabsService.reorderTab(sourceTabId, targetFullIndex)
  }

  const handlePinZoneNativeDragOver = (e: DragEvent) => {
    if (
      !e.dataTransfer?.types.includes('application/x-nitorel-tab-id') ||
      e.dataTransfer?.types.includes('application/x-nitorel-pinned-tab-id')
    ) {
      return
    }
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    pinZoneNativeDragOver = true
  }

  const handlePinZoneNativeDragLeave = () => {
    pinZoneNativeDragOver = false
  }

  const handlePinZoneNativeDrop = async (e: DragEvent) => {
    pinZoneNativeDragOver = false
    if (e.dataTransfer?.getData('application/x-nitorel-pinned-tab-id')) return
    const tabId = e.dataTransfer?.getData('application/x-nitorel-tab-id')
    if (!tabId) return
    const tab = tabsService.tabs.find((t) => t.id === tabId)
    if (!tab || tab.pinned) return
    e.preventDefault()
    e.stopPropagation()
    await tabsService.pinTab(tab.id)
    const pinnedCount = tabsService.tabs.filter((t) => t.pinned).length
    await tabsService.reorderTab(tab.id, Math.max(0, pinnedCount - 1))
  }

  const startRenamePinnedTab = (tab: TabItem) => {
    renamingPinnedTabId = tab.id
    renamingPinnedTitle = tab.customTitle || tab.view?.titleValue || ''
  }

  const submitRenamePinnedTab = async (e: Event) => {
    e.preventDefault()
    if (!renamingPinnedTabId) return
    await tabsService.renameTab(renamingPinnedTabId, renamingPinnedTitle)
    renamingPinnedTabId = null
    renamingPinnedTitle = ''
  }

  const cancelRenamePinnedTab = () => {
    renamingPinnedTabId = null
    renamingPinnedTitle = ''
  }

  const stripTrailingSlashes = (value: string) => {
    let end = value.length
    while (end > 0 && value.charCodeAt(end - 1) === 47) end -= 1
    return end === value.length ? value : value.slice(0, end)
  }

  const canReuseActiveBlankTab = () => {
    const active = tabsService.activeTab
    return Boolean(active && !active.pinned && active.view?.urlValue === 'surf://surf/notebook')
  }

  const findOpenCollectionTab = (url: string) => {
    const normalized = stripTrailingSlashes(url)
    return (
      tabsService.tabs.find((t) => stripTrailingSlashes(t.view?.urlValue ?? '') === normalized) ??
      tabsService.tabs.find((t) => matchesCollectionLinkTab(t.view?.urlValue ?? '', url))
    )
  }

  const handleOpenCollectionLink = (item: SurfCollectionItem, newTab: boolean) => {
    if (!item.url) return
    if (!newTab) {
      const existingTab = findOpenCollectionTab(item.url)
      if (existingTab) {
        tabsService.setActiveTab(existingTab.id, true)
        return
      }
    }
    const target = !newTab && canReuseActiveBlankTab() ? 'active_tab' : 'tab'
    void browser.navigateToUrl(item.url, { target })
  }

  const handlePinCollectionLink = async (item: SurfCollectionItem) => {
    if (!item.url) return
    let tab = findOpenCollectionTab(item.url)
    if (!tab) {
      tab = await tabsService.create(item.url, { active: true, activate: true })
    } else {
      await tabsService.setActiveTab(tab.id, true)
    }
    if (!tab.pinned) {
      await tabsService.pinTab(tab.id)
      const pinnedCount = tabsService.tabs.filter((t) => t.pinned).length
      await tabsService.reorderTab(tab.id, Math.max(0, pinnedCount - 1))
    }
    if (item.title && !tab.customTitle) {
      await tabsService.renameTab(tab.id, item.title)
    }
  }

  const handleOpenAllCollectionLinks = (items: SurfCollectionItem[]) => {
    if (!items.length) return
    const seen = new Set<string>()
    const activeIsBlank = canReuseActiveBlankTab()
    let usedActiveBlank = false
    for (const item of items) {
      if (!item.url) continue
      const key = stripTrailingSlashes(item.url)
      if (seen.has(key)) continue
      seen.add(key)

      const existing = findOpenCollectionTab(item.url)
      if (existing) {
        if (!usedActiveBlank) {
          tabsService.setActiveTab(existing.id, true)
          usedActiveBlank = true
        }
        continue
      }

      if (activeIsBlank && !usedActiveBlank) {
        usedActiveBlank = true
        void browser.navigateToUrl(item.url, { target: 'active_tab' })
      } else {
        void browser.navigateToUrl(item.url, { target: 'tab' })
      }
    }
  }

  const applyFooterBookmarks = (snap: SurfCollectionsSnapshot | null | undefined) => {
    if (!snap) return
    footerCollections = Array.isArray(snap.collections) ? snap.collections : []
    footerBookmarkItems = Array.isArray(snap.items) ? snap.items : []
  }

  const handlePinActiveToRootBookmark = async () => {
    if (!/^https?:\/\//i.test(activeUrl)) return
    const bmApi = window.api as unknown as FooterBookmarksApi
    const res = await bmApi.surfCollectionsMutate?.({
      type: 'add-links',
      collectionId: null,
      links: [{ url: activeUrl, title: activeTitle || undefined }]
    })
    if (res?.ok) applyFooterBookmarks(res.snapshot)
  }

  // Resize handle functions
  const rafCbk = () => {
    tabsWidth = targetTabsWidth
    raf = null
  }

  const handleResizeMouseDown = (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    document.body.style.userSelect = 'none'
    document.body.style.cursor = 'col-resize'

    window.addEventListener('mousemove', handleResizingMouseMove, { capture: true })
    window.addEventListener('mouseup', handleResizingMouseUp, { capture: true, once: true })
    isResizingWidth = true
  }

  const handleResizingMouseMove = (e: MouseEvent) => {
    e.preventDefault()
    targetTabsWidth = Math.max(220, Math.min(targetTabsWidth + e.movementX, 420))
    if (raf === null) raf = requestAnimationFrame(rafCbk)
  }

  const handleResizingMouseUp = (e: MouseEvent) => {
    e.preventDefault()
    window.removeEventListener('mousemove', handleResizingMouseMove, { capture: true })
    isResizingWidth = false
    document.body.style.userSelect = ''
    document.body.style.cursor = ''
    localStorage.setItem(WIDTH_STORAGE_KEY, String(Math.round(targetTabsWidth)))
  }

  $effect(() => {
    if (containerHeight > 0 && tabsService.tabs.length > 0) {
      layoutCalculation = calculateVerticalTabLayout(
        tabsService.tabs,
        containerHeight,
        tabsService.activeTabIdValue
      )
      needsScrolling = needsVerticalScrolling(tabsService.tabs, containerHeight)
    }
  })

  $effect(() => {
    const applyRestoredPreferences = () => {
      // Cancel an in-flight drag so its mouseup cannot overwrite the restored width.
      if (isResizingWidth) {
        window.removeEventListener('mousemove', handleResizingMouseMove, { capture: true })
        window.removeEventListener('mouseup', handleResizingMouseUp, { capture: true })
        isResizingWidth = false
        document.body.style.userSelect = ''
        document.body.style.cursor = ''
      }
      if (raf !== null) {
        cancelAnimationFrame(raf)
        raf = null
      }
      const width = Number(localStorage.getItem(WIDTH_STORAGE_KEY) || 276)
      targetTabsWidth = tabsWidth = Number.isFinite(width)
        ? Math.max(220, Math.min(420, width))
        : 276
      uiState = loadSidebarUiState(localStorage)
    }
    window.addEventListener(SURF_PREFS_RESTORED, applyRestoredPreferences)
    return () => window.removeEventListener(SURF_PREFS_RESTORED, applyRestoredPreferences)
  })
  onMount(() => {
    const ownerWindow = containerElement.ownerDocument.defaultView ?? window
    const updateHeight = () => {
      if (!containerElement) return
      containerHeight = measureContainerHeight(containerElement)
    }

    const debouncedUpdateHeight = useDebounce(updateHeight, 16)

    const handleResize = () => {
      isResizing = true
      updateHeight()
      debouncedUpdateHeight().then(() => {
        isResizing = false
      })
    }

    const handleGlobalKeydown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && panel && !(e.target instanceof HTMLInputElement)) {
        localFooterElement?.querySelector<HTMLButtonElement>('.local-toggle.open')?.focus()
        panel = null
        return
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        filterInputElement?.focus()
        filterInputElement?.select()
      }
    }

    const handleGlobalPointerDown = (e: PointerEvent) => {
      if (!panel) return
      const target = e.target as Node | null
      if (localFooterElement && target && localFooterElement.contains(target)) return
      panel = null
    }

    tick().then(() => updateHeight())
    ownerWindow.addEventListener('resize', handleResize)
    ownerWindow.addEventListener('keydown', handleGlobalKeydown)
    ownerWindow.addEventListener('pointerdown', handleGlobalPointerDown)

    const resizeObserver = new ResizeObserver(() => {
      handleResize()
    })
    if (containerElement) {
      resizeObserver.observe(containerElement)
    }

    const bmApi = window.api as unknown as FooterBookmarksApi
    if (bmApi.surfCollectionsGet) {
      void bmApi
        .surfCollectionsGet()
        .then(applyFooterBookmarks)
        .catch(() => {})
    }
    const unsubBookmarks = bmApi.onSurfCollectionsChanged?.(applyFooterBookmarks)

    return () => {
      unsubBookmarks?.()
      ownerWindow.removeEventListener('resize', handleResize)
      ownerWindow.removeEventListener('keydown', handleGlobalKeydown)
      ownerWindow.removeEventListener('pointerdown', handleGlobalPointerDown)
      resizeObserver.disconnect()
    }
  })

  onDestroy(() => {
    cleanupDropIndicators()
  })

  $effect(() => {
    if (tabsService.activeTab && scrollContainerElement) {
      const activeTabElement = scrollContainerElement.querySelector(
        `#tab-${tabsService.activeTab.id}`
      )
      if (activeTabElement) {
        activeTabElement.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest'
        })
      }
    }
  })
</script>

<div
  class="vertical-tabs-list"
  class:floating
  bind:this={containerElement}
  style:--tabsWidth={tabsWidth + 'px'}
  class:mac={isMac()}
>
  <div
    class="tabs-scroll-container"
    class:needs-scrolling={needsScrolling}
    bind:this={scrollContainerElement}
  >
    <!-- Live search filter across pinned tabs, collections & open tabs -->
    <div class="sidebar-filter">
      <svg
        class="filter-icon"
        viewBox="0 0 24 24"
        width="15"
        height="15"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <circle cx="11" cy="11" r="7" />
        <path d="M20 20l-3.5-3.5" />
      </svg>
      <input
        bind:this={filterInputElement}
        type="search"
        bind:value={sidebarFilter}
        placeholder={L(
          'Sekme, koleksiyon veya yer imi ara…',
          'Search tabs, collections, or bookmarks…'
        )}
        aria-label={L(
          'Sekme, koleksiyon veya yer imi ara',
          'Search tabs, collections, or bookmarks'
        )}
        spellcheck="false"
        onkeydown={(e) => {
          if (e.key === 'Escape') {
            sidebarFilter = ''
            filterInputElement?.blur()
          }
        }}
      />
      {#if sidebarFilter}
        <button
          type="button"
          class="filter-clear"
          aria-label={L('Aramayı temizle', 'Clear search')}
          onclick={() => (sidebarFilter = '')}
        >
          ×
        </button>
      {:else}
        <span class="kbd-hint" aria-hidden="true">{isMac() ? '⌘K' : 'Ctrl + K'}</span>
      {/if}
    </div>

    <!-- 1. Pinned Tabs: dedicated favicon-only grid (completely isolated from open-tabs reorder) -->
    <section
      class="pinned-section"
      class:drag-over={pinZoneNativeDragOver}
      aria-label={L('Sabit sekmeler', 'Pinned tabs')}
      use:HTMLDragZone.action={{
        id: 'vertical-tabs-pin-zone',
        accepts: dnd.acceptUnpinnedTabDrag
      }}
      onDrop={dnd.handlePinZoneDrop}
      ondragover={handlePinZoneNativeDragOver}
      ondragleave={handlePinZoneNativeDragLeave}
      ondrop={handlePinZoneNativeDrop}
    >
      <header class="section-head">
        <span class="section-title">
          <svg
            class="sec-icon"
            viewBox="0 0 24 24"
            width="15"
            height="15"
            fill="none"
            stroke="currentColor"
            stroke-width="1.9"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M15 4.5l-4 4L7 10l-1.5 1.5 7 7L14 17l1.5-4 4-4L15 4.5z" />
            <path d="M9 15l-4.5 4.5" />
          </svg>
          <span class="section-label">{L('Sabit Sekmeler', 'Pinned Tabs')}</span>
          {#if allPinnedTabs.length > 0}
            <span class="section-count" data-pinned-count>{allPinnedTabs.length}</span>
          {/if}
        </span>

        <select
          class="grid-density"
          aria-label={L('Sabit sekme sütun sayısı', 'Pinned tabs column count')}
          title={L('Sabit sekme sütun sayısı', 'Pinned tabs column count')}
          value={uiState.pinnedGridColumns}
          onchange={(e) => {
            const cols = PINNED_COLUMN_OPTIONS.find(
              (option) => option === Number(e.currentTarget.value)
            )
            if (cols !== undefined) persistUiState({ ...uiState, pinnedGridColumns: cols })
          }}
        >
          {#each PINNED_COLUMN_OPTIONS as cols (cols)}
            <option value={cols}>{cols}</option>
          {/each}
        </select>
      </header>

      <div class="pinned-grid" style:--pinned-cols={uiState.pinnedGridColumns}>
        {#each pinnedTabs as tab (tab.id)}
          <VerticalPinnedTab
            {tab}
            active={tabsService.activeTab?.id === tab.id}
            onRequestRename={startRenamePinnedTab}
            onReorderPinned={handleReorderPinned}
          />
        {/each}

        <button
          type="button"
          class="pin-add-tile"
          title={canPinActiveTab
            ? L('Etkin sekmeyi sabitle', 'Pin active tab')
            : L('Yeni sekme aç', 'Open new tab')}
          aria-label={canPinActiveTab
            ? L('Etkin sekmeyi sabitle', 'Pin active tab')
            : L('Yeni sekme aç', 'Open new tab')}
          onclick={handlePinActiveTab}
        >
          +
        </button>
      </div>

      {#if renamingPinnedTabId}
        <form class="pinned-rename-form" onsubmit={submitRenamePinnedTab}>
          <input
            type="text"
            use:focusOnMount
            bind:value={renamingPinnedTitle}
            placeholder={L('Sabit sekme adı…', 'Pinned tab name…')}
            maxlength="80"
            aria-label={L('Sabit sekme adını düzenle', 'Edit pinned tab name')}
            onkeydown={(e) => {
              if (e.key === 'Escape') cancelRenamePinnedTab()
            }}
          />
          <button type="submit" class="mini-save" title={L('Kaydet', 'Save')}>✓</button>
          <button
            type="button"
            class="mini-cancel"
            title={L('İptal', 'Cancel')}
            onclick={cancelRenamePinnedTab}
          >
            ×
          </button>
        </form>
      {/if}
    </section>

    <div class="sidebar-divider"></div>

    <!-- 2. Local Tab Collections (independent from Marks; drop tabs here to save) -->
    <SidebarCollectionsTree
      collapsed={uiState.collectionsSectionCollapsed}
      expandedIds={expandedCollectionSet}
      {activeUrl}
      {activeTitle}
      searchFilter={sidebarFilter}
      resolveTabById={(tabId) => {
        const found = tabsService.tabs.find((t) => t.id === tabId)
        return found
          ? {
              url: found.view?.urlValue ?? '',
              title: found.customTitle || found.view?.titleValue || ''
            }
          : null
      }}
      onToggleSection={() =>
        persistUiState({
          ...uiState,
          collectionsSectionCollapsed: !uiState.collectionsSectionCollapsed
        })}
      onToggleExpand={(id) => persistUiState(toggleCollectionExpanded(uiState, id))}
      onEnsureExpanded={(id) => persistUiState(ensureCollectionExpanded(uiState, id))}
      onOpenLink={handleOpenCollectionLink}
      onOpenAllLinks={handleOpenAllCollectionLinks}
      onPinLink={handlePinCollectionLink}
    />

    <div class="sidebar-divider"></div>

    <!-- 3. Open Unpinned Tabs (strictly unpinned count & unpinned-only reorder zone) -->
    <section class="tabs-section" aria-label={L('Açık sekmeler', 'Open tabs')}>
      <header class="section-head">
        <span class="section-title">
          <svg
            class="sec-icon"
            viewBox="0 0 24 24"
            width="15"
            height="15"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <rect x="4" y="6" width="13" height="12" rx="2" />
            <path d="M8 6V4a1 1 0 0 1 1-1h10a2 2 0 0 1 2 2v10a1 1 0 0 1-1 1h-3" />
          </svg>
          <span class="section-label">{L('Açık Sekmeler', 'Open Tabs')}</span>
          <span class="section-dot" aria-hidden="true">·</span>
          <span class="open-count" data-unpinned-count>{allUnpinnedTabs.length}</span>
        </span>
        <button
          type="button"
          class="group-mini header-action"
          title={L('Yeni sekme klasörü', 'New tab folder')}
          aria-label={L('Yeni sekme klasörü', 'New tab folder')}
          onclick={() => startGroupEdit()}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M3 7V5h6l3 3h9v12H3z" />
            <path d="M12 11v6m-3-3h6" />
          </svg>
        </button>
        {#if allUnpinnedTabs.length > 0}
          <button
            type="button"
            class="save-tabs-btn header-action"
            aria-label={L('Açık sekmeleri koleksiyona kaydet', 'Save open tabs to collection')}
            aria-busy={savingTabsToCollection}
            data-save-tabs-collection
            disabled={savingTabsToCollection}
            title={L(
              'Tüm açık web sekmelerini yeni bir koleksiyon klasörüne kaydet',
              'Save all open web tabs to a new collection folder'
            )}
            onclick={handleSaveAllOpenTabsToCollection}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M12 3l8 4.5-8 4.5-8-4.5z" />
              <path d="M4 12l8 4.5 8-4.5M4 16.5l8 4.5 8-4.5" />
            </svg>
          </button>
          <button
            type="button"
            class="save-tabs-btn clear-tabs-btn"
            aria-label={L('Sabitlenmemiş sekmeleri kapat', 'Close unpinned tabs')}
            data-clear-open-tabs
            title={L(
              'Bu çalışma alanındaki sabitlenmemiş sekmelerin hepsini kapat (geri alınabilir)',
              'Close all unpinned tabs in this workspace (can be undone)'
            )}
            onclick={handleClearOpenTabs}
          >
            {L('Temizle', 'Clear')}
          </button>
        {/if}
      </header>

      {#if clearedTabCount > 0}
        <small class="save-feedback clear-feedback" role="status">
          {L(`${clearedTabCount} sekme kapatıldı`, `${clearedTabCount} tabs closed`)}
          <button type="button" class="undo-clear" onclick={handleUndoClear}>
            {L('Geri al', 'Undo')}
          </button>
        </small>
      {/if}

      {#if savedTabsBanner || savingTabsToCollection}
        <small class="save-feedback" role="status">
          {savedTabsBanner || L('Kaydediliyor…', 'Saving…')}
        </small>
      {/if}

      {#if editingGroup !== null}
        <form class="group-form" onsubmit={submitGroup}>
          <input
            type="text"
            use:focusOnMount
            bind:value={groupName}
            maxlength="48"
            placeholder={L('Klasör adı', 'Folder name')}
            aria-label={L('Sekme klasörü adı', 'Tab folder name')}
            onkeydown={(e) => {
              if (e.key === 'Escape') editingGroup = null
            }}
          />
          <button type="submit" class="group-mini">✓</button>
          <button
            type="button"
            class="group-mini"
            aria-label={L('İptal', 'Cancel')}
            onclick={() => (editingGroup = null)}>×</button
          >
        </form>
        {#if groupError}<small role="status">{groupError}</small>{/if}
      {/if}
      {#each workspaceGroups as group (group.id)}
        {@const members = groupTabs(group)}
        <div class="open-tab-group">
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div
            class="group-head"
            class:group-drop={dragGroup === group.id}
            ondragover={(e) => groupDragOver(e, group.id)}
            ondragleave={() => (dragGroup = null)}
            ondrop={(e) => groupDrop(e, group.id)}
          >
            <button
              class="group-title"
              type="button"
              aria-expanded={!group.collapsed || !!normalizedSidebarFilter}
              onclick={() => toggleTabGroup(group.id)}
            >
              <span aria-hidden="true"
                >{group.collapsed && !normalizedSidebarFilter ? '▸' : '▾'}</span
              >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.7"
                aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10H3z" /></svg
              >
              <span class="group-name" title={group.name}>{group.name}</span>
              <span class="group-count"
                >{allUnpinnedTabs.filter((t) => group.tabIds.includes(t.id)).length}</span
              >
            </button>
            <button
              type="button"
              class="group-mini"
              title={L('Etkin sekmeyi bu klasöre taşı', 'Move active tab to this folder')}
              aria-label={L('Etkin sekmeyi bu klasöre taşı', 'Move active tab to this folder')}
              disabled={!allUnpinnedTabs.some((t) => t.id === tabsService.activeTab?.id)}
              onclick={() => {
                const id = tabsService.activeTab?.id
                if (id) moveTabToGroup(id, group.id, $workspacesStore.activeWorkspaceId)
              }}>+</button
            >
            <button
              type="button"
              class="group-mini"
              title={L('Klasörü yeniden adlandır', 'Rename folder')}
              aria-label={L('Klasörü yeniden adlandır', 'Rename folder')}
              onclick={() => startGroupEdit(group)}>✎</button
            >
            <button
              type="button"
              class="group-mini"
              title={L('Klasörü kaldır (sekmeler açık kalır)', 'Remove folder (tabs stay open)')}
              aria-label={L('Klasörü kaldır, sekmeleri açık tut', 'Remove folder, keep tabs open')}
              onclick={() => deleteTabGroup(group.id)}>×</button
            >
          </div>
          {#if !group.collapsed || normalizedSidebarFilter}
            <div class="group-members">
              {#each members as tab (tab.id)}
                <div class="group-tab-row">
                  <div class="group-tab-content">
                    <VerticalUnpinnedTab
                      {tab}
                      active={tabsService.activeTab?.id === tab.id}
                      height={36}
                      showCloseButton={true}
                      {isResizing}
                    />
                  </div>
                  <button
                    type="button"
                    class="group-mini group-remove"
                    title={L('Klasörden çıkar', 'Remove from folder')}
                    aria-label={L('Sekmeyi klasörden çıkar', 'Remove tab from folder')}
                    onclick={() => moveTabToGroup(tab.id, null, $workspacesStore.activeWorkspaceId)}
                    >↗</button
                  >
                </div>
              {:else}
                <span class="group-empty"
                  >{normalizedSidebarFilter
                    ? L('Eşleşme yok', 'No matches')
                    : L('Sekmeleri buraya sürükle', 'Drag tabs here')}</span
                >
              {/each}
            </div>
          {/if}
        </div>
      {/each}
      {#if workspaceGroups.length > 0}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
          class="group-root-drop"
          class:group-drop={dragGroup === 'root'}
          ondragover={(e) => groupDragOver(e, 'root')}
          ondragleave={() => (dragGroup = null)}
          ondrop={(e) => groupDrop(e, null)}
        >
          {L('Klasör dışına taşı', 'Move out of folder')}
        </div>
      {/if}
      {#each workspaceSplitGroups as entry (entry.group.id)}
        {@const groupActive = entry.tabs.some((t) => t.id === tabsService.activeTab?.id)}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
          class="split-tab-group"
          class:active={groupActive}
          class:drop-over={dragSplitGroupId === entry.group.id}
          data-split-group-card={entry.group.id}
          ondragover={(e) => splitGroupDragOver(e, entry.group)}
          ondragleave={() => {
            if (dragSplitGroupId === entry.group.id) dragSplitGroupId = null
          }}
          ondrop={(e) => splitGroupDrop(e, entry.group)}
        >
          <div class="split-group-head">
            <span class="split-group-label">
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <rect x="3" y="4" width="18" height="16" rx="2" />
                <line x1="12" y1="4" x2="12" y2="20" />
                {#if entry.tabs.length >= 3}
                  <line x1="12" y1="12" x2="21" y2="12" />
                {/if}
              </svg>
              <span>{L('Bölünmüş', 'Split')} · {entry.tabs.length}</span>
            </span>
            <button
              type="button"
              class="split-group-unsplit"
              title={L(
                'Bölünmüş grubu ayır (sekmeler açık kalır)',
                'Dissolve split group (tabs stay open)'
              )}
              aria-label={L('Bölünmüş grubu ayır', 'Dissolve split group')}
              onclick={() => dissolveSplitGroup(entry.group.id)}
            >
              {L('Ayır', 'Unsplit')}
            </button>
          </div>
          <div class="split-group-items">
            {#each entry.tabs as tab, tabIdx (tab.id)}
              <div class="split-group-item" class:has-sep={tabIdx > 0}>
                <VerticalUnpinnedTab
                  {tab}
                  active={tabsService.activeTab?.id === tab.id}
                  height={34}
                  showCloseButton={true}
                  {isResizing}
                />
              </div>
            {/each}
          </div>
        </div>
      {/each}
      <div
        class="ungrouped-tabs"
        axis="vertical"
        use:HTMLAxisDragZone.action={{
          accepts: dnd.acceptUnpinnedReorderDrag
        }}
        onDrop={dnd.handleUnpinnedTabDrop}
      >
        {#each looseTabs as tab (tab.id)}
          <VerticalUnpinnedTab
            {tab}
            active={tabsService.activeTab?.id === tab.id}
            height={36}
            showCloseButton={true}
            {isResizing}
          />
        {/each}
      </div>

      <div class="add-tab-btn-container">
        <button type="button" class="new-tab-btn" onclick={handleNewTab}>
          <span class="new-tab-plus" aria-hidden="true">
            <svg
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              stroke-width="1.9"
              stroke-linecap="round"
            >
              <path d="M8 3.25v9.5M3.25 8h9.5" />
            </svg>
          </span>
          <span class="new-tab-label">{L('Yeni Sekme', 'New Tab')}</span>
          <span class="kbd-hint" aria-hidden="true">{isMac() ? '⌘T' : 'Ctrl + T'}</span>
        </button>
      </div>
    </section>
  </div>

  <div
    class="local-footer"
    bind:this={localFooterElement}
    onfocusout={(e) => {
      if (e.relatedTarget instanceof Node && !e.currentTarget.contains(e.relatedTarget))
        panel = null
    }}
  >
    {#each footerTools as tool (tool.id)}
      <button
        type="button"
        class="local-toggle"
        class:open={panel === tool.id}
        aria-expanded={panel === tool.id}
        onclick={() => (panel = panel === tool.id ? null : tool.id)}
      >
        <svg
          width="17"
          height="17"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linejoin="round"
          stroke-linecap="round"
          aria-hidden="true"><path d={tool.icon} /></svg
        >
        <span class="local-toggle-label">{footerToolLabel(tool.id)}</span>
      </button>
    {/each}
    {#if panel === 'bookmarks'}
      <div
        class="local-popover"
        role="region"
        aria-label={L('Yer İmleri', 'Bookmarks')}
        data-local-bookmarks-popover
      >
        <div class="local-popover-head">
          <span>{L('Yer İmleri', 'Bookmarks')}</span>
          <span class="local-count">{footerBookmarkItems.length}</span>
        </div>
        <div class="local-popover-list">
          {#if /^https?:\/\//i.test(activeUrl)}
            <button
              type="button"
              class="local-item"
              onclick={() => void handlePinActiveToRootBookmark()}
            >
              <span class="local-item-dot" aria-hidden="true"></span>
              <span class="local-item-name">
                {L('+ Bu sayfayı yer imine sabitle', '+ Pin this page to bookmarks')}
              </span>
            </button>
          {/if}
          {#each footerRootLinks as item (item.id)}
            <button
              type="button"
              class="local-item"
              class:active={stripTrailingSlashes(activeUrl) === stripTrailingSlashes(item.url)}
              onclick={(e) => {
                panel = null
                handleOpenCollectionLink(item, e.ctrlKey || e.metaKey || e.shiftKey)
              }}
              onauxclick={(e) => {
                if (e.button === 1) {
                  panel = null
                  handleOpenCollectionLink(item, true)
                }
              }}
            >
              <span class="local-item-dot" aria-hidden="true"></span>
              <span class="local-item-name">{item.title}</span>
            </button>
          {/each}
          {#each footerTopFolders as folder (folder.id)}
            {@const folderLinks = footerBookmarkItems.filter((it) => it.collectionId === folder.id)}
            <button
              type="button"
              class="local-item"
              class:active={footerExpandedFolderId === folder.id}
              onclick={() =>
                (footerExpandedFolderId = footerExpandedFolderId === folder.id ? null : folder.id)}
            >
              <span class="local-item-dot" aria-hidden="true"></span>
              <span class="local-item-name">{folder.name} ({folderLinks.length})</span>
            </button>
            {#if footerExpandedFolderId === folder.id}
              {#each folderLinks as item (item.id)}
                <button
                  type="button"
                  class="local-item"
                  style="padding-left: 20px;"
                  onclick={(e) => {
                    panel = null
                    handleOpenCollectionLink(item, e.ctrlKey || e.metaKey || e.shiftKey)
                  }}
                >
                  <span class="local-item-name">{item.title}</span>
                </button>
              {/each}
            {/if}
          {/each}
          {#if footerRootLinks.length === 0 && footerTopFolders.length === 0}
            <small class="archive-note">{L('Henüz yer imi yok.', 'No bookmarks yet.')}</small>
          {/if}
        </div>
      </div>
    {:else if panel === 'profiles'}
      <div class="local-popover" role="region" aria-label={L('Profiller', 'Profiles')}>
        <div class="local-popover-head">{L('Profiller', 'Profiles')}</div>
        <div class="local-popover-list"><WorkspaceSwitcher /></div>
      </div>
    {:else if panel === 'archive'}
      <div class="local-popover" role="region" aria-label={L('Arşiv', 'Archive')}>
        <div class="local-popover-head">
          {L('Arşiv', 'Archive')} <span class="local-count">{archivedTabs.length}</span>
        </div>
        <div class="local-popover-list">
          <label class="archive-head"
            >{L('Otomatik arşivleme', 'Auto-archive')}
            <select
              aria-label={L(
                'Otomatik sekme arşivleme süresi (tüm çalışma alanları)',
                'Auto-archive tab delay (all workspaces)'
              )}
              title={L(
                'Tüm çalışma alanları için otomatik arşivleme',
                'Auto-archive for all workspaces'
              )}
              value={$tabArchiveStore.minutes}
              onchange={(e) => {
                const ok = setArchiveMinutes(normalizeArchiveMinutes(Number(e.currentTarget.value)))
                archiveError = ok ? '' : L('Ayar kaydedilemedi.', 'Could not save setting.')
              }}
            >
              {#each ARCHIVE_MINUTES as minutes (minutes)}
                <option value={minutes}
                  >{minutes === 0
                    ? L('Kapalı', 'Off')
                    : minutes === 1440
                      ? L('24 saat', '24 hours')
                      : minutes === 10080
                        ? L('7 gün', '7 days')
                        : L(`${minutes} dk`, `${minutes} min`)}</option
                >
              {/each}
            </select>
          </label>
          {#if archiveError}<small role="status">{archiveError}</small>{/if}
          {#each archivedTabs.filter(matchesTabFilter) as tab (tab.id)}
            <button
              type="button"
              class="archive-restore"
              title={L('Sekmeyi geri getir ve aç', 'Restore and open tab')}
              onclick={() => restoreTab(tab)}
            >
              <span>
                {tab.customTitle || tab.view?.titleValue || tab.view?.urlValue || L('Sekme', 'Tab')}
              </span><span aria-hidden="true">↗</span>
            </button>
          {:else}
            <small class="archive-note">
              {L('Arşivde eşleşen sekme yok.', 'No matching tabs in archive.')}
            </small>
          {/each}
          {#if archivedTabs.length > 0}
            <button
              type="button"
              class="archive-restore-all"
              onclick={() => {
                archiveError = restoreArchivedTabs(archivedTabs.map((t) => t.id))
                  ? ''
                  : L('Arşiv kaydı güncellenemedi.', 'Could not update archive.')
              }}>{L('Bu alandaki tümünü geri getir', 'Restore all in this workspace')}</button
            >
          {/if}
          <small class="archive-note">
            {L(
              'Arşiv sekmeleri kapatmaz; açık sekme listesinden ayırır.',
              'Archiving does not close tabs; it moves them out of the open tabs list.'
            )}
          </small>
        </div>
      </div>
    {/if}
  </div>

  {#if !floating}
    <div
      class="resize-handle"
      onmousedown={handleResizeMouseDown}
      data-resizing={isResizingWidth}
    ></div>
  {/if}
</div>

<style lang="scss">
  .archive-head {
    display: flex;
    align-items: center;
    gap: 5px;
  }
  .archive-restore,
  .archive-restore-all {
    display: flex;
    align-items: center;
    gap: 6px;
    background: transparent;
    border: 0;
    color: inherit;
    font: inherit;
    font-size: 12px;
    text-align: left;
    cursor: pointer;
    padding: 6px;
    border-radius: 6px;
  }
  .archive-head select {
    max-width: 90px;
    font: inherit;
    font-size: 11px;
    color: inherit;
    background: light-dark(#fffdf9, #29241e);
    border: 1px solid light-dark(#1b171225, #ffffff25);
    border-radius: 6px;
    padding: 4px;
  }
  .archive-restore {
    width: 100%;
    justify-content: space-between;
  }
  .archive-restore span:first-child {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    min-width: 0;
  }
  .archive-restore:hover,
  .archive-restore-all:hover {
    background: light-dark(#1b171210, #ffffff12);
  }
  .archive-restore:focus-visible,
  .archive-restore-all:focus-visible {
    outline: 2px solid #c9853e;
  }
  .archive-note {
    display: block;
    font-size: 11px;
    padding: 4px 6px;
    opacity: 0.75;
  }

  .open-tab-group {
    margin: 2px 0;
    app-region: no-drag;
  }
  .split-tab-group {
    margin: 4px 0 6px;
    padding: 4px;
    border-radius: 12px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.14), rgba(239, 228, 207, 0.16));
    background: light-dark(rgba(255, 253, 248, 0.72), rgba(42, 38, 32, 0.65));
    app-region: no-drag;
    transition:
      border-color 120ms ease,
      background-color 120ms ease,
      box-shadow 120ms ease;

    &.active {
      border-color: light-dark(rgba(201, 133, 62, 0.52), rgba(240, 149, 89, 0.55));
      background: light-dark(rgba(255, 252, 244, 0.94), rgba(50, 44, 37, 0.88));
      box-shadow: 0 2px 8px light-dark(rgba(201, 133, 62, 0.12), rgba(0, 0, 0, 0.3));
    }

    &.drop-over {
      border-style: dashed;
      border-color: light-dark(#c9853e, #f09559);
      background: light-dark(rgba(201, 133, 62, 0.14), rgba(201, 133, 62, 0.22));
    }
  }
  .split-group-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 2px 6px 4px;
    gap: 6px;
  }
  .split-group-label {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 11px;
    font-weight: 650;
    color: light-dark(#7c5223, #f0c28a);
  }
  .split-group-unsplit {
    border: 0;
    background: transparent;
    color: light-dark(#6c6356, #b5ab9c);
    font: inherit;
    font-size: 10.5px;
    font-weight: 600;
    padding: 2px 6px;
    border-radius: 5px;
    cursor: pointer;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.12));
      color: light-dark(#1b1712, #ffffff);
    }
  }
  .split-group-items {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .split-group-item.has-sep {
    border-top: 1px solid light-dark(rgba(27, 23, 18, 0.07), rgba(239, 228, 207, 0.08));
    padding-top: 2px;
  }
  .group-head,
  .group-form,
  .group-tab-row {
    display: flex;
    align-items: center;
    gap: 3px;
    min-width: 0;
  }
  .group-head {
    padding: 3px;
    border-radius: 8px;
    background: light-dark(#1b171209, #ffffff0a);
  }
  .group-title {
    display: flex;
    align-items: center;
    gap: 5px;
    flex: 1;
    min-width: 0;
    padding: 5px 3px;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 12px;
    text-align: left;
    cursor: pointer;
  }
  .group-title svg {
    flex-shrink: 0;
  }
  .group-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    flex: 1;
  }
  .group-count,
  .group-empty {
    font-size: 11px;
    opacity: 0.7;
  }
  .group-mini {
    flex-shrink: 0;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 11px;
    padding: 5px;
    border-radius: 5px;
    cursor: pointer;
    app-region: no-drag;
  }
  .group-mini:hover:not(:disabled) {
    background: light-dark(#1b171218, #ffffff20);
  }
  .group-mini:disabled {
    opacity: 0.35;
    cursor: default;
  }
  .group-mini:focus-visible,
  .group-title:focus-visible {
    outline: 2px solid #c9853e;
    outline-offset: -2px;
  }
  .group-members {
    margin-left: 11px;
    padding-left: 5px;
    border-left: 1px solid light-dark(#1b171220, #ffffff20);
  }
  .group-tab-content {
    flex: 1;
    min-width: 0;
  }
  .group-empty {
    display: block;
    padding: 6px;
  }
  .group-root-drop {
    border: 1px dashed light-dark(#1b171225, #ffffff25);
    border-radius: 6px;
    padding: 5px;
    text-align: center;
    font-size: 11px;
    opacity: 0.8;
  }
  .group-drop {
    outline: 2px dashed #c9853e;
    outline-offset: -2px;
    opacity: 1;
  }
  .group-form input {
    flex: 1;
    min-width: 0;
    font: inherit;
    font-size: 12px;
    color: inherit;
    background: transparent;
    border: 1px solid #c9853e;
    padding: 5px;
    border-radius: 6px;
  }

  .vertical-tabs-list {
    position: relative;
    height: 100%;
    width: var(--tabsWidth, 276px);
    min-width: 220px;
    max-width: 420px;
    padding-top: 3rem;
    display: flex;
    flex-direction: column;
    --fold-width: 0.5rem;
    &:not(.mac) {
      padding-top: 0rem;
    }
  }

  .vertical-tabs-list.floating {
    width: 100%;
    min-width: 0;
    max-width: none;
    padding-top: 0;
  }

  .tabs-scroll-container {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px 10px 10px;
    overflow-y: auto;
    overflow-x: hidden;

    &::-webkit-scrollbar {
      width: 6px;
    }

    &::-webkit-scrollbar-track {
      background: transparent;
    }

    &::-webkit-scrollbar-thumb {
      background: light-dark(rgba(27, 23, 18, 0.16), rgba(239, 228, 207, 0.18));
      border-radius: 3px;

      &:hover {
        background: light-dark(rgba(27, 23, 18, 0.28), rgba(239, 228, 207, 0.32));
      }
    }
  }

  .sidebar-filter {
    position: relative;
    display: flex;
    align-items: center;
    padding: 0 0 2px;
    app-region: no-drag;

    .filter-icon {
      position: absolute;
      left: 10px;
      color: light-dark(#887f72, #8e8579);
      pointer-events: none;
    }

    input {
      width: 100%;
      box-sizing: border-box;
      padding: 8px 56px 8px 32px;
      border-radius: 10px;
      border: 1px solid light-dark(rgba(27, 23, 18, 0.12), rgba(239, 228, 207, 0.15));
      background: light-dark(rgba(255, 253, 248, 0.85), rgba(38, 34, 28, 0.72));
      color: light-dark(#1b1712, #f4efe5);
      font: inherit;
      font-size: 13px;
      outline: none;
      transition:
        border-color 120ms ease,
        background-color 120ms ease;

      &::placeholder {
        color: light-dark(#887f72, #8e8579);
      }

      &:focus {
        border-color: light-dark(rgba(224, 122, 63, 0.55), rgba(240, 149, 89, 0.55));
        background: light-dark(#fffdf9, #24201a);
      }
    }

    .kbd-hint {
      position: absolute;
      right: 7px;
      pointer-events: none;
    }
  }

  .kbd-hint {
    font-size: 11px;
    font-weight: 550;
    color: light-dark(#766d60, #9d9486);
    background: light-dark(rgba(27, 23, 18, 0.055), rgba(255, 255, 255, 0.08));
    padding: 2px 6px;
    border-radius: 6px;
    flex-shrink: 0;
  }

  .filter-clear {
    position: absolute;
    right: 8px;
    border: none;
    background: transparent;
    color: light-dark(#766d60, #9b9182);
    font: inherit;
    font-size: 15px;
    cursor: pointer;
    padding: 0 4px;
    line-height: 1;

    &:hover {
      color: light-dark(#1b1712, #ffffff);
    }
  }

  .section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 2px 4px 4px;
  }

  .section-title {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: 13.5px;
    font-weight: 650;
    letter-spacing: -0.01em;
    color: light-dark(#1b1712, #f4efe5);
    min-width: 0;
  }

  .sec-icon {
    color: light-dark(#4c453c, #c7bfb2);
    flex-shrink: 0;
  }

  .section-count {
    font-size: 11.5px;
    font-weight: 600;
    color: light-dark(#6d6253, #b5ab9c);
    background: light-dark(rgba(27, 23, 18, 0.075), rgba(255, 255, 255, 0.1));
    padding: 1px 7px;
    border-radius: 999px;
    line-height: 1.35;
  }

  .section-dot {
    color: light-dark(#8a7f70, #8f8678);
  }

  .open-count {
    color: light-dark(#4c453c, #d4ccc0);
    font-weight: 650;
  }

  .pinned-section {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 4px 2px 6px;
    border-radius: 12px;
    app-region: no-drag;
    transition:
      background-color 120ms ease,
      outline-color 120ms ease;

    &.drag-over,
    &:global([data-drag-target='true']) {
      background: light-dark(rgba(224, 122, 63, 0.14), rgba(240, 149, 89, 0.16));
      outline: 1.5px dashed light-dark(#e07a3f, #f09559);
      outline-offset: -1px;
    }
  }

  .grid-density {
    flex-shrink: 0;
    width: 38px;
    height: 26px;
    border-radius: 7px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.14), rgba(239, 228, 207, 0.16));
    background: transparent;
    color: light-dark(#1b1712, #f3eadb);
    font: inherit;
    font-size: 11px;
    cursor: pointer;
  }

  .pinned-grid {
    display: grid;
    grid-template-columns: repeat(
      auto-fill,
      minmax(max(38px, calc((100% + 7px) / var(--pinned-cols, 5) - 7px)), 1fr)
    );
    gap: 7px;
  }

  .pin-add-tile {
    width: 100%;
    aspect-ratio: 1;
    min-height: 38px;
    border-radius: 12px;
    border: 1px dashed light-dark(rgba(27, 23, 18, 0.18), rgba(239, 228, 207, 0.22));
    background: light-dark(rgba(255, 253, 248, 0.45), rgba(45, 41, 35, 0.35));
    color: light-dark(#6d6253, #b5ab9c);
    font-size: 18px;
    line-height: 1;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition:
      background-color 110ms ease,
      border-color 110ms ease,
      color 110ms ease;

    &:hover {
      border-style: solid;
      border-color: light-dark(rgba(27, 23, 18, 0.28), rgba(239, 228, 207, 0.32));
      background: light-dark(#fffdf9, rgba(58, 53, 45, 0.78));
      color: light-dark(#1b1712, #ffffff);
    }
  }

  .pinned-rename-form {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 4px 2px 0;

    input {
      flex: 1;
      min-width: 0;
      padding: 5px 8px;
      border-radius: 7px;
      border: 1px solid light-dark(rgba(224, 122, 63, 0.55), rgba(240, 149, 89, 0.55));
      background: light-dark(#fff, #1d1a16);
      color: light-dark(#1b1712, #f4efe5);
      font: inherit;
      font-size: 13px;
      outline: none;
    }

    .mini-save,
    .mini-cancel {
      width: 26px;
      height: 26px;
      border-radius: 7px;
      border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(255, 255, 255, 0.18));
      background: light-dark(#fff, #26221c);
      color: light-dark(#1b1712, #f4efe5);
      font-size: 13px;
      cursor: pointer;
      flex-shrink: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    .mini-save {
      background: light-dark(#1b1712, #f4efe5);
      color: light-dark(#faf7f0, #1b1712);
      border-color: transparent;
    }
  }

  .sidebar-divider {
    height: 1px;
    background: light-dark(rgba(27, 23, 18, 0.1), rgba(239, 228, 207, 0.12));
    margin: 2px 4px;
    flex-shrink: 0;
  }

  .tabs-section {
    display: flex;
    flex-direction: column;
    gap: 4px;
    app-region: no-drag;
  }

  .ungrouped-tabs {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .add-tab-btn-container {
    flex-shrink: 0;
    padding: 6px 0 4px;
    app-region: no-drag;
  }

  .new-tab-btn {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 10px;
    border-radius: 10px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.14), rgba(239, 228, 207, 0.16));
    background: light-dark(rgba(255, 253, 248, 0.72), rgba(45, 41, 35, 0.48));
    color: light-dark(#2b261f, #e7dfd3);
    font: inherit;
    font-size: 13.5px;
    font-weight: 520;
    cursor: pointer;
    transition:
      background-color 110ms ease,
      border-color 110ms ease;

    &:hover {
      background: light-dark(#fffdf9, rgba(58, 53, 45, 0.8));
      border-color: light-dark(rgba(27, 23, 18, 0.26), rgba(239, 228, 207, 0.28));
      color: light-dark(#1b1712, #ffffff);
    }

    .new-tab-plus {
      width: 18px;
      height: 18px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: 6px;
      background: light-dark(rgba(27, 23, 18, 0.06), rgba(239, 228, 207, 0.08));
      color: light-dark(#4a4238, #d8cfc1);
      flex-shrink: 0;
    }

    .new-tab-label {
      flex: 1;
      text-align: left;
    }
  }

  .local-footer {
    position: relative;
    flex-shrink: 0;
    padding: 8px 10px 10px;
    border-top: 1px solid light-dark(rgba(27, 23, 18, 0.1), rgba(239, 228, 207, 0.12));
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    container-type: inline-size;
    app-region: no-drag;
  }

  .local-popover {
    position: absolute;
    left: 10px;
    right: 10px;
    bottom: calc(100% + 6px);
    z-index: 40;
    display: flex;
    flex-direction: column;
    max-height: min(320px, 55vh);
    border-radius: 12px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.14), rgba(239, 228, 207, 0.18));
    background: light-dark(#fffdf9, #24201a);
    box-shadow:
      0 12px 28px light-dark(rgba(27, 23, 18, 0.16), rgba(0, 0, 0, 0.52)),
      0 2px 6px light-dark(rgba(27, 23, 18, 0.08), rgba(0, 0, 0, 0.3));
    overflow: hidden;
    animation: localPopIn 120ms ease-out;
  }

  @keyframes localPopIn {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .local-popover-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 9px 11px 7px;
    border-bottom: 1px solid light-dark(rgba(27, 23, 18, 0.08), rgba(239, 228, 207, 0.1));
    font-size: 12px;
    font-weight: 650;
    color: light-dark(#5b544a, #c7bfb2);
  }

  .local-popover-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 6px;
    overflow-y: auto;
    overscroll-behavior: contain;

    &::-webkit-scrollbar {
      width: 5px;
    }

    &::-webkit-scrollbar-track {
      background: transparent;
    }

    &::-webkit-scrollbar-thumb {
      background: light-dark(rgba(27, 23, 18, 0.16), rgba(239, 228, 207, 0.18));
      border-radius: 3px;
    }
  }

  .local-toggle {
    width: 100%;
    display: flex;
    align-items: center;
    flex-direction: column;
    justify-content: center;
    gap: 4px;
    min-height: 48px;
    padding: 5px 0;
    border: 1px solid transparent;
    border-radius: 9px;
    background: transparent;
    color: light-dark(#3b352d, #d4ccc0);
    font: inherit;
    font-size: clamp(10px, 4cqi, 12px);
    font-weight: 560;
    cursor: pointer;
    text-align: left;
    transition:
      background-color 110ms ease,
      border-color 110ms ease,
      color 110ms ease;

    &:hover,
    &.open {
      background: light-dark(rgba(27, 23, 18, 0.06), rgba(255, 255, 255, 0.075));
      color: light-dark(#1b1712, #ffffff);
    }

    &.open {
      border-color: light-dark(rgba(224, 122, 63, 0.35), rgba(240, 149, 89, 0.35));
    }
  }

  .local-toggle:focus-visible {
    outline: 2px solid currentColor;
  }
  .archive-head {
    justify-content: space-between;
    font-size: 12px;
    flex-wrap: wrap;
  }
  @media (prefers-reduced-motion: reduce) {
    .local-popover {
      animation: none;
    }
    .local-toggle {
      transition: none;
    }
  }
  .local-count {
    font-size: 11.5px;
    font-weight: 600;
    color: light-dark(#6d6253, #b5ab9c);
    background: light-dark(rgba(27, 23, 18, 0.075), rgba(255, 255, 255, 0.1));
    padding: 1px 7px;
    border-radius: 999px;
    line-height: 1.35;
  }

  .local-item {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 7px 9px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: light-dark(#3b352d, #e7dfd3);
    font: inherit;
    font-size: 13px;
    font-weight: 500;
    text-align: left;
    cursor: pointer;
    transition:
      background-color 100ms ease,
      color 100ms ease;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.065), rgba(255, 255, 255, 0.08));
      color: light-dark(#1b1712, #ffffff);
    }

    &.active {
      background: light-dark(rgba(224, 122, 63, 0.12), rgba(240, 149, 89, 0.16));
      color: light-dark(#b84e15, #f6ad7b);
      font-weight: 600;

      .local-item-dot {
        background: light-dark(#e07a3f, #f09559);
      }
    }
  }

  .local-item-dot {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    flex-shrink: 0;
    background: light-dark(rgba(27, 23, 18, 0.22), rgba(239, 228, 207, 0.25));
  }

  .local-item-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .resize-handle {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    width: var(--fold-width);
    cursor: ew-resize;
    user-select: none;
    app-region: no-drag;

    &::before {
      content: '';
      z-index: 5;
      position: absolute;
      left: calc(50%);
      top: 50%;
      height: 30%;
      width: 3px;
      transform: translate(-50%, -50%);
      background: transparent;
      border-radius: 20px;
      transition: background 123ms ease-out;
    }

    &:hover::before {
      background: light-dark(rgba(27, 23, 18, 0.25), rgba(255, 255, 255, 0.2));
    }

    &:active::before,
    &[data-resizing='true']::before {
      background: light-dark(rgba(27, 23, 18, 0.5), rgba(255, 255, 255, 0.35));
      width: 4px;
    }
  }

  .save-tabs-btn {
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(255, 255, 255, 0.16));
    background: light-dark(rgba(255, 255, 255, 0.7), rgba(255, 255, 255, 0.06));
    color: inherit;
    font-size: 11px;
    font-weight: 600;
    padding: 2px 7px;
    border-radius: 7px;
    cursor: pointer;
    white-space: nowrap;

    &:hover:not(:disabled) {
      border-color: #c9853e;
    }

    &:disabled {
      opacity: 0.55;
      cursor: default;
    }
  }

  .clear-tabs-btn {
    flex: 0 0 auto;
    width: auto;
    height: 26px;
    padding: 0 9px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    line-height: 1;
    color: light-dark(rgba(27, 23, 18, 0.78), rgba(243, 234, 219, 0.82));
    transition:
      color 120ms ease,
      border-color 120ms ease,
      background 120ms ease;

    &:hover:not(:disabled) {
      color: light-dark(#1b1712, #f3eadb);
      border-color: #c9853e;
      background: light-dark(rgba(201, 133, 62, 0.08), rgba(201, 133, 62, 0.14));
    }
  }

  :global([data-tab-id^='tab-']) {
    view-transition-name: var(--tab-id);
  }

  .tabs-scroll-container {
    container-type: inline-size;
    min-height: 0;
    min-width: 0;
  }

  .section-head {
    min-width: 0;
    justify-content: flex-start;
    gap: 4px;
    min-height: 28px;
  }

  .section-title {
    flex: 1;
    gap: 5px;
    white-space: nowrap;
    font-size: 12.5px;
  }

  .section-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }

  .section-count,
  .open-count {
    flex-shrink: 0;
    font-size: 10px;
  }

  .section-count {
    padding: 1px 5px;
  }

  .section-dot {
    display: none;
  }

  .header-action {
    color: light-dark(#1b1712, #f3eadb);
    flex: 0 0 26px;
    width: 26px;
    height: 26px;
    padding: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .header-action:focus-visible,
  .clear-tabs-btn:focus-visible,
  .grid-density:focus-visible {
    outline: 2px solid currentColor;
    outline-offset: 1px;
  }

  .save-feedback {
    padding: 2px 6px;
    font-size: 11px;
    overflow-wrap: anywhere;
  }

  .clear-feedback {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .undo-clear {
    border: none;
    background: none;
    padding: 0;
    color: #c9853e;
    font: inherit;
    font-weight: 650;
    cursor: pointer;

    &:hover {
      text-decoration: underline;
    }
  }

  .local-toggle {
    min-width: 0;
    text-align: center;
  }

  .local-toggle-label {
    max-width: 100%;
    line-height: 1.2;
    overflow-wrap: normal;
  }

  @container (max-width: 240px) {
    .kbd-hint {
      display: none;
    }

    .sidebar-filter input {
      padding-right: 26px;
    }

    .section-title {
      font-size: 12px;
      gap: 4px;
    }

    .clear-tabs-btn {
      padding: 0 7px;
      font-size: 10.5px;
    }

    .pinned-grid {
      gap: 5px;
    }
  }

  @container (max-width: 190px) {
    .section-head {
      padding-inline: 0;
    }

    .section-title .sec-icon {
      display: none;
    }
  }
</style>
