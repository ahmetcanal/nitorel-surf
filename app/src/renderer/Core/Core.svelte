<script lang="ts">
  import { onMount, onDestroy, tick } from 'svelte'
  import { SvelteMap } from 'svelte/reactivity'
  import { get as readStore, writable as routingWritable } from 'svelte/store'
  import { TabsServiceEmitterNames, type TabItem } from '@deta/services/tabs'
  import { routingHost, resolveWorkspaceRoute } from './stores/workspaceRoutingModel'
  import { tabArchiveStore, archiveTabs, restoreArchivedTabs } from './stores/tabArchive'
  import { archiveCandidates } from './stores/tabArchiveModel'
  import { tabGroupsStore } from './stores/tabGroups'
  import { TAB_GROUPS_KEY } from './stores/tabGroupsModel'
  import { WORKSPACES_STORAGE_KEY } from './stores/workspacesModel'
  import { TAB_ARCHIVE_KEY } from './stores/tabArchiveModel'
  import { planCloudLayout } from './stores/cloudLayoutRestore'
  import type { IdentityMap } from '../../main/surfStableIdentity'
  import {
    planCloudPreferences,
    persistCloudPreferences,
    SIDEBAR_WIDTH_KEY,
    SURF_PREFS_RESTORED
  } from './stores/cloudPreferencesRestore'
  import {
    ROUTING_STORAGE_KEY,
    normalizeRoutingState,
    MAX_ROUTING_RULES
  } from './stores/workspaceRoutingModel'
  import { GITHUB_REPOS_KEY, normalizeGitHubRepos } from './stores/githubPanel'
  import { SIDEBAR_UI_STORAGE_KEY } from './components/Tabs/sidebarCollectionsTree'
  import { normalizeArchiveMinutes } from './stores/tabArchiveModel'
  import { loadSidebarUiState } from './components/Tabs/sidebarCollectionsTree'
  import { loadGitHubRepos } from './stores/githubPanel'
  import {
    workspaceRoutingStore,
    setWorkspaceRoutingEnabled,
    saveWorkspaceRoute,
    deleteWorkspaceRoute
  } from './stores/workspaceRouting'

  import { useLogScope, setLogLevel } from '@deta/utils/io'
  import { ViewLocation, ViewType, type Fn } from '@deta/types'

  import { ShortcutActions } from '@deta/services/shortcuts'
  import { editableActions, sanitizeShortcutOverrides } from '../../shared/shortcutPolicy'
  import { initServices } from '@deta/services/helpers'
  import { handlePreloadEvents } from './handlers/preloadEvents'

  import WebContentsView from './components/WebContentsView.svelte'
  import TabsListWrapper from './components/Tabs/TabsListWrapper.svelte'
  import FloatingSidebar from './components/Tabs/FloatingSidebar.svelte'
  import {
    tabOrientation,
    toggleTabOrientation,
    TabOrientation,
    initializeTabOrientation
  } from '@deta/services/tabs'
  import NavigationBar from './components/NavigationBar/NavigationBar.svelte'
  import BookmarksBar from './components/NavigationBar/BookmarksBar.svelte'
  import FindInPageBar from './components/NavigationBar/FindInPageBar.svelte'
  import {
    normalizeDeskCustomization,
    shouldShowBookmarksBar,
    type NormalizedDeskCustomization
  } from '../../shared/deskCustomization'
  import HistoryModal from './components/NavigationBar/HistoryModal.svelte'
  import DownloadsModal from './components/NavigationBar/DownloadsModal.svelte'
  import TabSearchModal from './components/NavigationBar/TabSearchModal.svelte'
  import ScreenshotModal from './components/NavigationBar/ScreenshotModal.svelte'
  import ShortcutsModal from './components/NavigationBar/ShortcutsModal.svelte'
  import ReadingListModal from './components/NavigationBar/ReadingListModal.svelte'
  import GlanceModal from './components/NavigationBar/GlanceModal.svelte'
  import SiteCustomizationModal from './components/NavigationBar/SiteCustomizationModal.svelte'
  import PasswordAutofillModal from './components/NavigationBar/PasswordAutofillModal.svelte'
  import PasswordSaveBanner, {
    type PasswordSavePrompt
  } from './components/NavigationBar/PasswordSaveBanner.svelte'
  import type { PaletteCommand } from './components/NavigationBar/commandPalette'
  import SyncEncryptionModal from './components/NavigationBar/SyncEncryptionModal.svelte'
  import WorkspaceLockModal from './components/NavigationBar/WorkspaceLockModal.svelte'
  import {
    resolveWorkspaceOpen,
    type WorkspaceLockRequest
  } from './components/NavigationBar/workspaceLockRequest'
  import AppSidebar from './components/Layout/AppSidebar.svelte'
  import { compactModeStore, toggleCompactMode } from './stores/compactMode'
  import {
    workspacesStore,
    WORKSPACE_COLORS,
    setActiveWorkspace,
    setActiveWorkspaceByIndex,
    createNewWorkspace,
    assignTabToWorkspace,
    recordWorkspaceActiveTab,
    pruneWorkspacesClosedTabs,
    getTabWorkspaceId
  } from './stores/workspaces'
  import {
    splitViewStore,
    openSplitWithTab,
    addSplitTab,
    removeSplitTab,
    getSplitTabIds,
    splitPaneGeometry,
    closeSplitView,
    setSplitRatio,
    reconcileSplitView,
    DEFAULT_SPLIT_RATIO
  } from './stores/splitView'
  import { fromStore } from 'svelte/store'
  import {
    splitDragStore,
    endSplitDrag,
    canAcceptSplitDrop,
    computeSplitDropOverlayBounds,
    resolveSplitDropSide,
    type SplitDropSide,
    type SplitOverlayBounds
  } from './stores/splitDrag'
  import Overlay from './components/Overlays/Overlay.svelte'
  import { isLinux, isMac, isWindows, ResourceTag, useDebounce, wait } from '@deta/utils'
  import { Button, prepareContextMenu } from '@deta/ui'
  import { debugMode } from './stores/debug'
  import AltWindowControls from './components/AltWindowControls.svelte'
  import { Icon } from '@deta/icons'
  import { checkAndCreateDemoItems } from '@deta/services'
  import { NitorelSync } from './nitorel/nitorelSync.svelte'
  import NitorelAccountButton from './nitorel/NitorelAccountButton.svelte'
  import { SelectionCaptureController } from './handlers/selectionCaptureController'

  const log = useLogScope('Core')

  const {
    config,
    viewManager,
    tabsService,
    keyboardManager,
    shortcutsManager,
    browser,
    resourceManager,
    notebookManager,
    ai
  } = initServices()

  // One Nitorel account for the browser and Surf's notes (see nitorel/nitorelSync.svelte.ts).
  const nitorelSync = new NitorelSync(resourceManager, notebookManager)
  const selectionCapture = new SelectionCaptureController(tabsService)
  onMount(() => {
    nitorelSync.start()
    const stopSelectionCapture = selectionCapture.start()
    const onFocus = () => nitorelSync.refreshAccount()
    window.addEventListener('focus', onFocus)
    return () => {
      window.removeEventListener('focus', onFocus)
      stopSelectionCapture()
      nitorelSync.stop()
    }
  })

  // Archive is a reversible sidebar classification, not a tab close or a renderer discard.
  $effect(() => {
    const activeId = tabsService.activeTab?.id
    const ids = $tabArchiveStore.ids
    const protectedIds = tabsService.tabs
      .filter(
        (t) => t.pinned || t.id === activeId || getSplitTabIds($splitViewStore).includes(t.id)
      )
      .map((t) => t.id)
    if (protectedIds.some((id) => ids.includes(id))) restoreArchivedTabs(protectedIds)
  })

  onMount(() => {
    const sweep = () => {
      const state = readStore(tabArchiveStore)
      if (!state.minutes) return
      try {
        const ids = archiveCandidates(state, tabsService.getTabLifecycleSnapshot())
        // No delete, close, unmount, or navigation. Existing tab records remain the source of truth.
        if (ids.length) archiveTabs(ids)
      } catch (error) {
        log.warn('Tab archive sweep skipped:', error)
      }
    }
    const timer = setInterval(sweep, 15_000)
    const offDeleted = tabsService.on(TabsServiceEmitterNames.DELETED, (id) =>
      restoreArchivedTabs([id])
    )
    return () => {
      clearInterval(timer)
      offDeleted()
    }
  })

  const activeTabView = $derived(tabsService.activeTab?.view)
  const emptyRoutingUrl = routingWritable('')
  const routingActiveUrlStore = $derived(activeTabView?.url ?? emptyRoutingUrl)

  // Register workspace & archive visibility provider immediately so tab close selection
  // and automatic open deduplication stay strictly inside the active workspace.
  tabsService.setWorkspaceVisibilityProvider({
    getActiveWorkspaceId: () => readStore(workspacesStore).activeWorkspaceId,
    getTabWorkspaceId: (tabId: string) => getTabWorkspaceId(readStore(workspacesStore), tabId),
    getArchivedTabIds: () => new Set(readStore(tabArchiveStore).ids),
    resolveTargetWorkspaceForUrl: (url: string) => {
      const wsState = readStore(workspacesStore)
      const routed = resolveWorkspaceRoute(
        readStore(workspaceRoutingStore),
        url,
        wsState.workspaces.map((w) => w.id)
      )
      return routed ?? wsState.activeWorkspaceId
    },
    restoreArchivedTab: (tabId: string) => {
      restoreArchivedTabs([tabId])
    }
  })

  // Listen only to actual new-tab events, not restored tabs or later navigations.
  // Blank new tabs are eligible on their first HTTP(S) URL.
  onMount(() => {
    const pending = new SvelteMap<string, () => void>()
    const stop = (id: string) => {
      const unsubscribe = pending.get(id)
      pending.delete(id)
      unsubscribe?.()
    }
    const created = (tab: TabItem) => {
      stop(tab.id)
      if (tab.pinned || tab.restoredFromCloud) return
      const initialState = readStore(workspacesStore)
      if (!initialState.tabWorkspaceMap[tab.id]) {
        assignTabToWorkspace(tab.id, initialState.activeWorkspaceId)
      }
      const initialWorkspace =
        readStore(workspacesStore).tabWorkspaceMap[tab.id] ?? initialState.activeWorkspaceId
      let settled = false
      let unsubscribe: (() => void) | undefined
      const onUrl = (url: string) => {
        if (settled || !routingHost(url)) return
        settled = true
        stop(tab.id)
        const current = readStore(workspacesStore)
        // Respect a manual move made before the first real navigation.
        const assigned = current.tabWorkspaceMap[tab.id]
        if (tab.pinned || (assigned && assigned !== initialWorkspace)) return
        const target = resolveWorkspaceRoute(
          readStore(workspaceRoutingStore),
          url,
          current.workspaces.map((w) => w.id)
        )
        if (target) {
          assignTabToWorkspace(tab.id, target)
          if (tabsService.activeTab?.id === tab.id) setActiveWorkspace(target)
        }
      }
      // Svelte subscriptions deliver their initial value synchronously.
      unsubscribe = tab.view.url.subscribe(onUrl)
      if (settled) unsubscribe()
      else pending.set(tab.id, unsubscribe)
    }
    const offCreated = tabsService.on(TabsServiceEmitterNames.CREATED, created)
    const offDeleted = tabsService.on(TabsServiceEmitterNames.DELETED, stop)
    return () => {
      offCreated()
      offDeleted()
      for (const id of pending.keys()) stop(id)
    }
  })

  let prevActiveTabId: string | null = null
  $effect(() => {
    const currentTab = tabsService.activeTab
    const nextId = currentTab?.id ?? null
    if (prevActiveTabId && prevActiveTabId !== nextId && config.settingsValue?.auto_toggle_pip) {
      const prevTab = tabsService.tabs.find((t) => t.id === prevActiveTabId)
      if (prevTab?.view?.isMediaPlayingValue) {
        void prevTab.view.webContents?.executeJavaScript(
          `(() => { const v = Array.from(document.querySelectorAll('video')).find((x) => !x.paused && !x.ended && x.readyState >= 2 && !x.disablePictureInPicture); if (v && !document.pictureInPictureElement) v.requestPictureInPicture().catch(() => {}); })()`,
          true
        )
      }
    }
    prevActiveTabId = nextId
  })

  let unsubs: Fn[] = []
  let activeTabNavigationBar: NavigationBar | undefined
  let findInPageBar: FindInPageBar | undefined
  let findInPageOpen = $state(false)
  let historyModalOpen = $state(false)
  let downloadsModalOpen = $state(false)
  let tabSearchModalOpen = $state(false)
  let tabSearchInitialQuery = $state('')
  let screenshotModalOpen = $state(false)
  let shortcutsModalOpen = $state(false)
  let siteCustomizationOpen = $state(false)
  let siteCustomizationUrl = $state('')
  let workspaceLockRequest = $state<WorkspaceLockRequest | null>(null)
  let readingListModalOpen = $state(false)
  let passwordAutofillModalOpen = $state(false)
  let syncEncryptionOpen = $state(false)
  let passwordSavePrompt = $state<PasswordSavePrompt | null>(null)
  let glanceUrl = $state<string | null>(null)
  let zenMode = $state(false)

  function exitZenMode() {
    window.api.exitZenMode()
  }

  function handleCoreKeyDown(event: KeyboardEvent) {
    const key = event.key.toLowerCase()
    if (
      zenMode &&
      (key === 'escape' || key === 'esc' || key === 'f8' || event.code === 'F8') &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !event.shiftKey
    ) {
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat) exitZenMode()
      return
    }
    keyboardManager.handleKeyDown(event)
  }
  let compactSidebarRevealed = $state(false)
  let mainLayoutElement: HTMLElement | undefined = $state()
  let compactHideTimer: ReturnType<typeof setTimeout> | null = null
  let tabContentsElement: HTMLDivElement | undefined = $state()
  let draggingSplitDivider = $state(false)
  let knownTabIds = new Set<string>()

  const activeWorkspace = $derived(
    $workspacesStore.workspaces.find((w) => w.id === $workspacesStore.activeWorkspaceId) ??
      $workspacesStore.workspaces[0]
  )

  // Horizontal tabs: Compact Mode hides the top tab strip until the pointer reaches the top edge.
  const compactTopBarHidden = $derived(
    $compactModeStore.enabled &&
      $tabOrientation === TabOrientation.Horizontal &&
      !compactSidebarRevealed
  )

  const splitTabs = $derived(
    getSplitTabIds($splitViewStore)
      .map((id) => tabsService.tabs.find((t) => t.id === id))
      .filter((t) => t !== undefined && t.id !== tabsService.activeTab?.id)
  )
  const secondarySplitTab = $derived(splitTabs[0] ?? null)
  const splitActive = $derived(Boolean(splitTabs.length && tabsService.activeTab))
  const multiSplit = $derived(splitActive && splitTabs.length > 1)
  const splitPaneCount = $derived(splitTabs.length + 1)

  const closeOverlayModals = () => {
    historyModalOpen = false
    downloadsModalOpen = false
    tabSearchModalOpen = false
    screenshotModalOpen = false
    shortcutsModalOpen = false
    workspaceLockRequest = null
    readingListModalOpen = false
    passwordAutofillModalOpen = false
    syncEncryptionOpen = false
    siteCustomizationOpen = false
    glanceUrl = null
  }

  const revealCompactSidebar = () => {
    if (compactHideTimer) {
      clearTimeout(compactHideTimer)
      compactHideTimer = null
    }
    compactSidebarRevealed = true
  }

  const scheduleHideCompactSidebar = () => {
    if (!$compactModeStore.enabled) return
    if (compactHideTimer) clearTimeout(compactHideTimer)
    compactHideTimer = setTimeout(() => {
      compactSidebarRevealed = false
      compactHideTimer = null
    }, 350)
  }

  // Keep workspace tab membership & active-tab memory synchronized.
  // Assign ANY currently unpinned tab missing a workspace mapping (including newly created
  // or freshly unpinned tabs in non-default workspaces) so open tabs never fall back to
  // workspaces[0] and disappear until another tab is closed.
  $effect(() => {
    if (!tabsService.hydrated) return
    const currentTabs = tabsService.tabs
    const currentIds = currentTabs.map((t) => t.id)
    const wsState = $workspacesStore
    for (const tab of currentTabs) {
      knownTabIds.add(tab.id)
      if (!tab.pinned && !wsState.tabWorkspaceMap[tab.id]) {
        assignTabToWorkspace(tab.id, wsState.activeWorkspaceId)
      }
    }
    for (const oldId of Array.from(knownTabIds)) {
      if (!currentIds.includes(oldId)) knownTabIds.delete(oldId)
    }
    pruneWorkspacesClosedTabs(currentIds)
    reconcileSplitView(currentIds, tabsService.activeTab?.id ?? null)
  })

  let lastSyncedActiveTabId: string | null = null
  $effect(() => {
    if (!tabsService.hydrated) return
    const active = tabsService.activeTab
    const activeId = active?.id ?? null
    if (activeId === lastSyncedActiveTabId) return
    lastSyncedActiveTabId = activeId
    if (active && !active.pinned) {
      // Read workspacesStore non-reactively so switching to an empty workspace
      // (while openNewTabPage() is still awaiting kv.create) does not snap
      // activeWorkspaceId back to the previous tab's workspace.
      const state = readStore(workspacesStore)
      const assigned = state.tabWorkspaceMap[active.id]
      if (!assigned) {
        assignTabToWorkspace(active.id, state.activeWorkspaceId)
        recordWorkspaceActiveTab(state.activeWorkspaceId, active.id)
        return
      }
      if (assigned !== state.activeWorkspaceId) {
        setActiveWorkspace(assigned)
      }
      const wsId = getTabWorkspaceId(state, active.id)
      recordWorkspaceActiveTab(wsId, active.id)
    }
  })

  $effect(() => {
    if (!tabsService.hydrated) return
    const active = tabsService.activeTab
    if (!active) return
    const ws = active.pinned
      ? $workspacesStore.activeWorkspaceId
      : getTabWorkspaceId($workspacesStore, active.id)
    for (const tab of splitTabs) {
      if (!tab.pinned && getTabWorkspaceId($workspacesStore, tab.id) !== ws) removeSplitTab(tab.id)
    }
  })

  // Keep ViewManager secondary split view synchronized with Split View store
  $effect(() => {
    const targetViewIds = splitActive ? splitTabs.map((tab) => tab.view.id) : []
    const previous = viewManager.splitViewIds
    if (
      previous.length !== targetViewIds.length ||
      previous.some((id, i) => id !== targetViewIds[i])
    ) {
      void viewManager.setSplitViewIds(targetViewIds, tabsService.activeTab?.view.id ?? null)
    }
  })

  const switchToWorkspace = (workspaceId: string) => {
    const nextState = setActiveWorkspace(workspaceId)
    if (
      splitTabs.some((tab) => !tab.pinned && getTabWorkspaceId(nextState, tab.id) !== workspaceId)
    ) {
      closeSplitView()
    }
    const wsTabs = tabsService.tabs.filter(
      (t) => !t.pinned && getTabWorkspaceId(nextState, t.id) === workspaceId
    )
    const rememberedId = nextState.lastActiveTabByWorkspace[workspaceId]
    const target =
      wsTabs.find((t) => t.id === rememberedId) ??
      wsTabs[0] ??
      tabsService.tabs.find((t) => t.pinned)
    if (target && target.id !== tabsService.activeTab?.id) {
      void tabsService.setActiveTab(target.id, true)
    } else if (wsTabs.length === 0) {
      tabsService.openNewTabPage()
    }
  }

  const switchToWorkspaceByIndex = (index: number) => {
    const target = setActiveWorkspaceByIndex(index)
    if (target) switchToWorkspace(target.id)
  }

  const toggleSplitViewAction = async () => {
    if (splitActive) {
      closeSplitView()
      return
    }
    const active = tabsService.activeTab
    if (!active) return
    const wsId = $workspacesStore.activeWorkspaceId
    const candidate = tabsService.tabs.find(
      (t) => t.id !== active.id && !t.pinned && getTabWorkspaceId($workspacesStore, t.id) === wsId
    )
    if (candidate) {
      restoreArchivedTabs([candidate.id])
      tabsService.activateTab(candidate.id)
      openSplitWithTab(active.id, candidate.id)
      return
    }
    const created = await tabsService.create('surf://surf/notebook', {
      active: false,
      activate: false
    })
    if (created && created.id !== active.id) {
      openSplitWithTab(active.id, created.id)
    }
  }

  const addPane = async (id: string) => {
    const primary = tabsService.activeTab
    const target = tabsService.tabs.find((t) => t.id === id)
    if (!primary || !target || id === primary.id || splitTabs.length >= 3 || target.pinned) return
    if (getTabWorkspaceId($workspacesStore, target.id) !== $workspacesStore.activeWorkspaceId)
      return
    restoreArchivedTabs([id])
    tabsService.activateTab(id)
    addSplitTab(primary.id, id)
  }

  const openUrlInSplitView = async (url: string, side: SplitDropSide = 'right') => {
    const active = tabsService.activeTab
    if (!active) {
      await tabsService.create(url, { active: true, activate: true })
      return
    }
    const openOnLeft = side === 'left' && !splitActive
    const created = await tabsService.create(url, {
      active: openOnLeft,
      activate: true
    })
    if (!created || created.id === active.id) return
    if (openOnLeft) {
      assignTabToWorkspace(created.id, $workspacesStore.activeWorkspaceId)
      restoreArchivedTabs([created.id])
      tabsService.activateTab(created.id)
      openSplitWithTab(created.id, active.id)
      return
    }
    if (tabsService.activeTab?.id === active.id && splitTabs.length < 3) {
      // Explicit split action overrides automatic routing for this new tab.
      assignTabToWorkspace(created.id, $workspacesStore.activeWorkspaceId)
      restoreArchivedTabs([created.id])
      tabsService.activateTab(created.id)
      addSplitTab(active.id, created.id)
    }
  }

  const splitDrag = fromStore(splitDragStore)
  let splitDragHoverSide = $state<SplitDropSide | null>(null)
  let splitDropBounds = $state<SplitOverlayBounds | null>(null)

  const splitDropEligible = $derived(
    splitDrag.current.active &&
      !zenMode &&
      canAcceptSplitDrop({
        draggedTabId: splitDrag.current.tabId,
        draggedUrl: splitDrag.current.url,
        activeTabId: tabsService.activeTab?.id ?? null,
        splitTabIds: splitTabs.map((t) => t.id)
      })
  )

  $effect(() => {
    if (!splitDropEligible || !tabContentsElement) {
      splitDropBounds = null
      splitDragHoverSide = null
      return
    }
    const updateBounds = () => {
      if (!tabContentsElement) return
      splitDropBounds = computeSplitDropOverlayBounds(tabContentsElement.getBoundingClientRect())
    }
    updateBounds()
    const onDragDone = () => {
      splitDragHoverSide = null
      endSplitDrag()
    }
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onDragDone()
    }
    window.addEventListener('dragend', onDragDone, { capture: true })
    window.addEventListener('keydown', onEscape, { capture: true })
    window.addEventListener('resize', updateBounds)
    return () => {
      window.removeEventListener('dragend', onDragDone, { capture: true })
      window.removeEventListener('keydown', onEscape, { capture: true })
      window.removeEventListener('resize', updateBounds)
    }
  })

  const handleSplitDragOver = (event: DragEvent, forcedSide?: SplitDropSide) => {
    event.preventDefault()
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move'
    }
    if (forcedSide) {
      splitDragHoverSide = forcedSide
      return
    }
    const target = event.currentTarget as HTMLElement | null
    if (!target) return
    const rect = target.getBoundingClientRect()
    splitDragHoverSide = resolveSplitDropSide(event.clientX, rect.left, rect.width)
  }

  const handleSplitDragDrop = async (event: DragEvent, forcedSide?: SplitDropSide) => {
    event.preventDefault()
    event.stopPropagation()
    const drag = splitDrag.current
    const side = forcedSide ?? splitDragHoverSide ?? 'right'
    splitDragHoverSide = null
    endSplitDrag()

    if (!drag.active) return
    const primary = tabsService.activeTab
    if (!primary) return

    if (drag.tabId) {
      const target = tabsService.tabs.find((t) => t.id === drag.tabId)
      if (!target || target.id === primary.id || splitTabs.length >= 3) return
      if (!target.pinned) {
        assignTabToWorkspace(target.id, $workspacesStore.activeWorkspaceId)
      }
      restoreArchivedTabs([target.id])
      tabsService.activateTab(target.id)
      if (side === 'left' && !splitActive) {
        openSplitWithTab(target.id, primary.id)
        await tabsService.setActiveTab(target.id, true)
      } else if (!splitActive) {
        openSplitWithTab(primary.id, target.id)
      } else {
        addSplitTab(primary.id, target.id)
      }
      return
    }

    if (drag.url) {
      await openUrlInSplitView(drag.url, side)
    }
  }

  const swapSplitTabs = async () => {
    const primary = tabsService.activeTab
    const secondary = secondarySplitTab
    if (!primary || !secondary) return
    openSplitWithTab(secondary.id, primary.id)
    await tabsService.setActiveTab(secondary.id, true)
  }

  const promoteSplitToPrimary = async () => {
    const secondary = secondarySplitTab
    if (!secondary) return
    closeSplitView()
    await tabsService.setActiveTab(secondary.id, true)
  }

  const handleSplitDividerMouseDown = (event: MouseEvent) => {
    if (!tabContentsElement) return
    event.preventDefault()
    event.stopPropagation()
    draggingSplitDivider = true
    document.body.style.userSelect = 'none'
    document.body.style.cursor = 'col-resize'

    const onMove = (moveEvent: MouseEvent) => {
      if (!tabContentsElement) return
      const rect = tabContentsElement.getBoundingClientRect()
      if (rect.width <= 0) return
      const pct = ((moveEvent.clientX - rect.left) / rect.width) * 100
      setSplitRatio(pct)
    }
    const onUp = () => {
      draggingSplitDivider = false
      document.body.style.userSelect = ''
      document.body.style.cursor = ''
      window.removeEventListener('mousemove', onMove, { capture: true })
    }
    window.addEventListener('mousemove', onMove, { capture: true })
    window.addEventListener('mouseup', onUp, { capture: true, once: true })
  }

  const openGlancePreview = (url: string) => {
    if (!/^https?:\/\//i.test(url)) return
    window.api.focusMainRenderer()
    closeOverlayModals()
    glanceUrl = url
  }

  const openFindInPage = () => {
    if (!tabsService.activeTab?.view) return
    closeOverlayModals()
    window.api.focusMainRenderer()
    findInPageOpen = true
    void tick().then(() => {
      void findInPageBar?.focusInput()
    })
  }

  const toggleHistoryModal = () => {
    window.api.focusMainRenderer()
    const next = !historyModalOpen
    closeOverlayModals()
    historyModalOpen = next
  }

  const toggleDownloadsModal = () => {
    window.api.focusMainRenderer()
    const next = !downloadsModalOpen
    closeOverlayModals()
    downloadsModalOpen = next
  }

  const toggleTabSearchModal = (initial = '') => {
    window.api.focusMainRenderer()
    const openingCommands = initial.startsWith('>')
    const next = tabSearchModalOpen && tabSearchInitialQuery === initial ? false : true
    closeOverlayModals()
    tabSearchInitialQuery = openingCommands ? '> ' : ''
    tabSearchModalOpen = next
  }

  async function requestWorkspaceLock(request: WorkspaceLockRequest) {
    const readStatus = (): ReturnType<typeof window.api.workspaceLockStatus> =>
      window.api.workspaceLockStatus({ id: request.id, name: request.name })
    if (request.mode === 'open') {
      const outcome = await resolveWorkspaceOpen(readStatus, () =>
        window.api.openWorkspaceSession(request)
      )
      if (outcome === 'opened') return
      if (outcome !== 'locked') {
        closeOverlayModals()
        window.api.focusMainRenderer()
        window.alert(
          outcome === 'status-error'
            ? 'Oturum kilidi doğrulanamadı; güvenlik nedeniyle oturum açılmadı.'
            : 'İzole oturum açılamadı. Sekme sınırına ulaşıldıysa bir sekmeyi kapatıp tekrar deneyin.'
        )
        return
      }
    } else if (request.mode === 'reset' && (await readStatus()) === 'unlocked') {
      await window.api.resetWorkspaceSession(request)
      return
    }
    closeOverlayModals()
    window.api.focusMainRenderer()
    workspaceLockRequest = request
  }

  const captureSurfCloudState = () => {
    const ws = readStore(workspacesStore),
      groups = readStore(tabGroupsStore),
      archive = readStore(tabArchiveStore),
      routing = readStore(workspaceRoutingStore),
      ui = loadSidebarUiState(localStorage)
    const safeText = (value: string | undefined, limit = 200) =>
      Array.from(value ?? '', (ch) =>
        ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? ' ' : ch
      )
        .join('')
        .slice(0, limit)
    const tabs = tabsService.tabs
      .filter((t) => {
        try {
          const u = new URL(t.view.urlValue ?? '')
          return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password
        } catch {
          return false
        }
      })
      .map((t) => ({
        id: t.id,
        workspaceId: getTabWorkspaceId(ws, t.id),
        url: t.view.urlValue,
        title: safeText(t.view.titleValue),
        customTitle: safeText(t.customTitle, 80),
        pinned: t.pinned
      }))
    const width = Number(localStorage.getItem('nitorel-vertical-sidebar-width') || 276)
    return {
      version: 1,
      format: 'nitorel-surf-sidebar',
      workspaces: ws.workspaces,
      activeWorkspaceId: ws.activeWorkspaceId,
      tabs,
      groups: groups.groups.filter((g) => ws.workspaces.some((w) => w.id === g.workspaceId)),
      archive,
      routing: {
        ...routing,
        rules: routing.rules.filter((r) => ws.workspaces.some((w) => w.id === r.workspaceId))
      },
      sidebar: { ...ui, width: Number.isFinite(width) ? Math.max(220, Math.min(420, width)) : 276 },
      githubRepos: loadGitHubRepos(localStorage)
    }
  }
  let surfAutoState = $state({ enabled: false, message: 'Otomatik bulut kaydı kapalı.' })
  let surfAutoPending = $state(false)
  const setSurfAutoState = async (action: 'enable' | 'tick' | 'stop') => {
    if (surfAutoPending) return
    surfAutoPending = true
    try {
      if (action === 'stop') surfAutoState = await window.api.stopSurfAutoSync()
      else {
        await tabsService.ready
        const state = captureSurfCloudState()
        if (action === 'enable') surfAutoState = await window.api.enableSurfAutoSync(state)
        else {
          const result = await window.api.tickSurfAutoSync(state)
          surfAutoState = { enabled: result.enabled, message: result.message }
          const pull = result.repoPull
          if (pull) {
            const unchanged = () =>
              JSON.stringify(loadGitHubRepos(localStorage)) === JSON.stringify(pull.before)
            if (!unchanged() || !(await window.api.checkSurfRepoPull(pull)) || !unchanged()) {
              surfAutoState = await window.api.stopSurfAutoSync()
              return
            }
            localStorage.setItem(GITHUB_REPOS_KEY, JSON.stringify(pull.after))
            window.dispatchEvent(new Event(SURF_PREFS_RESTORED))
            surfAutoState = {
              enabled: true,
              message: 'GitHub depoları birleştirildi; sonraki kontrol R2 sürümünü doğrulayacak.'
            }
          }
        }
      }
    } catch {
      surfAutoState = {
        enabled: surfAutoState.enabled,
        message: 'Otomatik kayıt işlemi başarısız.'
      }
    } finally {
      surfAutoPending = false
    }
  }
  onMount(() => {
    // Renderer reload must not inherit unattended consent from a previous renderer.
    void setSurfAutoState('stop')
    const timer = setInterval(() => {
      if (surfAutoState.enabled) void setSurfAutoState('tick')
    }, 5 * 60_000)
    return () => {
      clearInterval(timer)
      void window.api.stopSurfAutoSync().catch(() => {})
    }
  })
  let surfLayoutRestoring = $state(false)
  const restoreSurfLayout = async () => {
    if (surfLayoutRestoring || surfAutoPending) return
    surfLayoutRestoring = true
    let started = false,
      created = 0,
      reused = 0,
      addedWorkspaces = 0,
      addedGroups = 0
    let failure = '',
      preferencesSummary = ''
    let imported: IdentityMap | undefined
    try {
      await setSurfAutoState('stop')
      await tabsService.ready
      const remote = await window.api.beginSurfLayoutRestore()
      if (!remote) return
      started = true
      const check = async () => {
        if (!(await window.api.checkSurfLayoutRestore()))
          throw Error('Hesap veya geri yükleme izni değişti.')
      }
      const ws = readStore(workspacesStore),
        gs = readStore(tabGroupsStore),
        ar = readStore(tabArchiveStore)
      const plan = planCloudLayout(
        remote,
        {
          workspaces: ws.workspaces,
          groups: gs.groups,
          tabs: tabsService.tabs.map((t) => ({
            id: t.id,
            workspaceId: getTabWorkspaceId(ws, t.id),
            url: t.view.urlValue ?? '',
            customTitle: t.customTitle ?? '',
            pinned: t.pinned,
            archived: ar.ids.includes(t.id),
            groupId: gs.groups.find((g) => g.tabIds.includes(t.id))?.id ?? null
          }))
        },
        () => crypto.randomUUID(),
        remote.identities
      )
      const identityPairs: IdentityMap = {
        workspaces: [...plan.workspaceMap].map(([wire, local]) => [local, wire]),
        groups: [...plan.groupMap].map(([wire, local]) => [local, wire]),
        tabs: []
      }
      await check()
      const current = readStore(workspacesStore)
      if (current !== ws) throw Error('Çalışma alanları değişti; tekrar deneyin.')
      if (plan.workspaces.length) {
        const next = { ...current, workspaces: [...current.workspaces, ...plan.workspaces] }
        localStorage.setItem(WORKSPACES_STORAGE_KEY, JSON.stringify(next))
        workspacesStore.set(next)
        addedWorkspaces = plan.workspaces.length
      }
      const currentGroups = readStore(tabGroupsStore)
      if (currentGroups !== gs) throw Error('Sekme grupları değişti; tekrar deneyin.')
      if (plan.groups.length) {
        const next = { groups: [...currentGroups.groups, ...plan.groups] }
        localStorage.setItem(TAB_GROUPS_KEY, JSON.stringify(next))
        tabGroupsStore.set(next)
        addedGroups = plan.groups.length
      }
      for (const t of plan.tabs) {
        if (t.existingId) {
          identityPairs.tabs.push([t.existingId, t.remoteId])
          reused++
          continue
        }
        await check()
        if (!readStore(workspacesStore).workspaces.some((w) => w.id === t.workspaceId))
          throw Error('Hedef çalışma alanı kaldırıldı.')
        if (
          t.groupId &&
          !readStore(tabGroupsStore).groups.some(
            (g) => g.id === t.groupId && g.workspaceId === t.workspaceId
          )
        )
          throw Error('Hedef grup kaldırıldı.')
        if (tabsService.tabs.length >= 500) throw Error('Sekme sınırı aşıldı.')
        const tab = await tabsService.create(t.url, {
          active: false,
          activate: false,
          cloudRestore: { pinned: t.pinned, customTitle: t.customTitle }
        })
        created++
        identityPairs.tabs.push([tab.id, t.remoteId])
        // The new tab is local immediately. Account checks stop further mutations, never close it.
        await check()
        const now = readStore(workspacesStore)
        if (!now.workspaces.some((w) => w.id === t.workspaceId))
          throw Error('Hedef çalışma alanı kaldırıldı.')
        const next = {
          ...now,
          tabWorkspaceMap: { ...now.tabWorkspaceMap, [tab.id]: t.workspaceId }
        }
        localStorage.setItem(WORKSPACES_STORAGE_KEY, JSON.stringify(next))
        workspacesStore.set(next)
        if (t.groupId) {
          const state = readStore(tabGroupsStore)
          if (!state.groups.some((g) => g.id === t.groupId && g.workspaceId === t.workspaceId))
            throw Error('Hedef grup kaldırıldı.')
          const next = {
            groups: state.groups.map((g) =>
              g.id === t.groupId ? { ...g, tabIds: [...g.tabIds, tab.id] } : g
            )
          }
          localStorage.setItem(TAB_GROUPS_KEY, JSON.stringify(next))
          tabGroupsStore.set(next)
        }
        if (t.archived) {
          const state = readStore(tabArchiveStore),
            next = { ...state, ids: [...new Set([...state.ids, tab.id])] }
          localStorage.setItem(TAB_ARCHIVE_KEY, JSON.stringify(next))
          tabArchiveStore.set(next)
        }
      }
      // The same explicitly confirmed snapshot and account lease cover preferences.
      const collectionSnapshot = await window.api.surfCollectionsGet()
      await check()
      const nowWorkspaces = readStore(workspacesStore)
      const preferences = planCloudPreferences(
        remote,
        {
          routing: readStore(workspaceRoutingStore),
          githubRepos: loadGitHubRepos(localStorage),
          sidebar: loadSidebarUiState(localStorage),
          collections: collectionSnapshot.collections
        },
        plan.workspaceMap,
        new Set(nowWorkspaces.workspaces.map((w) => w.id)),
        {
          normalizeRoutingState,
          maxRoutingRules: MAX_ROUTING_RULES,
          normalizeGitHubRepos,
          normalizeArchiveMinutes
        }
      )
      const nextArchive = { ...readStore(tabArchiveStore), minutes: preferences.archiveMinutes }
      persistCloudPreferences(localStorage, [
        [ROUTING_STORAGE_KEY, JSON.stringify(preferences.routing)],
        [GITHUB_REPOS_KEY, JSON.stringify(preferences.githubRepos)],
        [SIDEBAR_UI_STORAGE_KEY, JSON.stringify(preferences.sidebar)],
        [SIDEBAR_WIDTH_KEY, String(preferences.width)],
        [TAB_ARCHIVE_KEY, JSON.stringify(nextArchive)]
      ])
      workspaceRoutingStore.set(preferences.routing)
      tabArchiveStore.set(nextArchive)
      window.dispatchEvent(new Event(SURF_PREFS_RESTORED))
      await check()
      // Commit mapping only after the complete approved local restore.
      imported = identityPairs
      preferencesSummary = ` Ayarlar uygulandı. Atlanan: ${preferences.skippedRoutes} yönlendirme, ${preferences.skippedRepos} GitHub deposu, ${preferences.skippedFolders} klasör görünümü.`
    } catch (err) {
      failure = err instanceof Error ? err.message : 'Bilinmeyen hata'
    } finally {
      if (started)
        await window.api
          .finishSurfLayoutRestore(
            `${created} yeni sekme · ${reused} mevcut eşleşme · ${addedWorkspaces} yeni alan · ${addedGroups} yeni grup. ${failure ? 'İşlem kısmen durdu: ' + failure : 'Eklemeli geri yükleme tamamlandı.'} Mevcut sekmeler kapatılmadı. Buluta yazılmadı.${preferencesSummary}`,
            failure ? undefined : imported
          )
          .catch(() => {})
      surfLayoutRestoring = false
    }
  }
  const settingsState = fromStore(config.settings)
  const deskConfig = $derived(normalizeDeskCustomization(settingsState.current?.desk_customization))
  $effect(() => {
    const configured = settingsState.current?.tabs_orientation
    if (configured === 'horizontal' || configured === 'vertical') {
      const target =
        configured === 'horizontal' ? TabOrientation.Horizontal : TabOrientation.Vertical
      if ($tabOrientation !== target) tabOrientation.set(target)
    }
  })
  const bookmarksBarVisible = $derived(
    shouldShowBookmarksBar(deskConfig.bookmarks_bar_mode, $tabOrientation, zenMode)
  )
  const setBookmarksBarMode = (nextMode: 'horizontal' | 'always' | 'off') => {
    const plain = JSON.parse(
      JSON.stringify({ ...deskConfig, bookmarks_bar_mode: nextMode })
    ) as NormalizedDeskCustomization
    void config.updateSettings({ desk_customization: plain })
  }

  const paletteCommands = $derived.by<PaletteCommand[]>(() => {
    const active = tabsService.activeTab
    const activeUrl = active?.view?.urlValue || ''
    const cmds: PaletteCommand[] = [
      {
        id: 'bookmarks-bar-toggle',
        title: bookmarksBarVisible ? 'Yer İmi Çubuğunu Gizle' : 'Yer İmi Çubuğunu Göster',
        subtitle: 'Klasörler ve sabit bağlantılar için hızlı erişim çubuğu',
        category: 'Araçlar',
        keywords: ['yer imi', 'bookmarks', 'bar', 'çubuk', 'hızlı'],
        run: () => setBookmarksBarMode(bookmarksBarVisible ? 'off' : 'always')
      },
      {
        id: 'site-customizations',
        title: 'Site Özelleştirmeleri (CSS / JavaScript)',
        subtitle: 'Siteye özel kod ekle, durdur veya sıfırla',
        category: 'Araçlar',
        keywords: ['css', 'js', 'javascript', 'userscript', 'style', 'site'],
        run: () => {
          window.api.focusMainRenderer()
          closeOverlayModals()
          siteCustomizationUrl = activeUrl
          siteCustomizationOpen = true
        }
      },
      {
        id: 'surf-state-auto-toggle',
        title: surfAutoState.enabled ? 'Otomatik R2 Kaydını Durdur' : 'Otomatik R2 Kaydını Aç',
        subtitle: surfAutoState.message,
        keywords: ['r2', 'sync', 'senkron', 'otomatik', 'bulut'],
        category: 'Nitorel',
        run: () => void setSurfAutoState(surfAutoState.enabled ? 'stop' : 'enable')
      },
      ...(surfAutoState.enabled
        ? [
            {
              id: 'surf-state-auto-now',
              title: 'R2 Otomatik Kaydı Şimdi Kontrol Et',
              subtitle: surfAutoState.message,
              keywords: ['r2', 'sync', 'senkron'],
              category: 'Nitorel' as const,
              run: () => void setSurfAutoState('tick')
            }
          ]
        : []),
      {
        id: 'surf-state-cloud-save',
        title: 'Tarayıcı Düzenini R2’ye Kaydet',
        subtitle:
          'Sabit sekmeler, çalışma alanları, koleksiyonlar, gruplar, arşiv ve sidebar ayarları',
        keywords: ['r2', 'sync', 'senkron', 'bulut', 'sidebar'],
        category: 'Nitorel',
        run: () => {
          void window.api.saveSurfCloudState(captureSurfCloudState())
        }
      },
      {
        id: 'surf-state-cloud-restore-layout',
        title: 'R2 Çalışma Alanlarını ve Sekmeleri Geri Yükle',
        subtitle:
          'Eksik sekmeleri ekle; sidebar, arşiv, yönlendirme ve GitHub ayarlarını geri yükle',
        keywords: ['r2', 'sync', 'senkron', 'bulut', 'sekme', 'çalışma alanı'],
        category: 'Nitorel',
        run: () => void restoreSurfLayout()
      },
      {
        id: 'surf-state-cloud-restore-collections',
        title: 'R2 Koleksiyonlarını Geri Yükle',
        subtitle: 'Buluttaki klasör ve bağlantıları mevcut koleksiyonlarla birleştir',
        keywords: ['r2', 'sync', 'senkron', 'bulut', 'koleksiyon', 'geri yükle'],
        category: 'Nitorel',
        run: async () => {
          await setSurfAutoState('stop')
          await window.api.restoreSurfCloudCollections()
        }
      },
      {
        id: 'surf-state-encryption',
        title: 'Senkron Şifrelemesi',
        subtitle: 'Sekme ve koleksiyon senkronunu uçtan uca şifrele',
        keywords: ['r2', 'sync', 'senkron', 'şifre', 'e2ee', 'parola'],
        category: 'Nitorel',
        run: async () => {
          await setSurfAutoState('stop')
          window.api.focusMainRenderer()
          closeOverlayModals()
          syncEncryptionOpen = true
        }
      },
      {
        id: 'surf-state-cloud-download',
        title: 'R2 Tarayıcı Durumunu İndir',
        subtitle: 'Bulut kopyasını JSON olarak kaydet; yerel düzeni değiştirme',
        keywords: ['r2', 'sync', 'senkron', 'bulut', 'yedek'],
        category: 'Nitorel',
        run: () => void window.api.downloadSurfCloudState()
      },
      {
        id: 'portable-backup-export',
        title: 'Bağlantı Yedeği Oluştur',
        subtitle: 'Açık sekmeler ve koleksiyonlar · yerel JSON · oturum verisi yok',
        keywords: ['yedek', 'backup', 'export', 'koleksiyon'],
        category: 'Araçlar',
        run: () =>
          void window.api.exportPortableBackup(
            tabsService.tabs.map((tab) => ({
              workspace: tab.pinned
                ? 'Sabit sekmeler'
                : ($workspacesStore.workspaces.find(
                    (w) => w.id === getTabWorkspaceId($workspacesStore, tab.id)
                  )?.name ?? 'Genel'),
              url: tab.view.urlValue ?? '',
              title: tab.view.titleValue ?? ''
            }))
          )
      },
      {
        id: 'portable-backup-restore',
        title: 'Bağlantı Yedeğini Geri Yükle',
        subtitle: 'Mevcut verileri silmeden yeni kurtarma koleksiyonu oluştur',
        keywords: ['yedek', 'restore', 'import', 'geri yükle'],
        category: 'Araçlar',
        run: () => void window.api.restorePortableBackup()
      },
      {
        id: 'zen-mode',
        title: zenMode ? 'Zen Modunu Kapat' : 'Zen Modunu Aç',
        subtitle: 'Tarayıcı çerçevesini ve araç çubuklarını gizle',
        shortcut: 'F8',
        keywords: ['zen', 'fullscreen', 'tam ekran', 'odak'],
        category: 'Görünüm',
        run: () => window.api.toggleZenMode()
      },
      {
        id: 'compact-mode',
        title: $compactModeStore.enabled
          ? 'Kompakt / Odak Modunu Kapat'
          : 'Kompakt / Odak Modunu Aç',
        subtitle: 'Sol sekme çubuğunu gizle ve tam okuma alanı aç',
        shortcut: 'Ctrl+Alt+C',
        keywords: ['compact', 'zen', 'odak', 'focus', 'sidebar', 'gizle'],
        category: 'Görünüm',
        run: () => {
          toggleCompactMode()
          compactSidebarRevealed = false
        }
      },
      {
        id: 'split-view',
        title: splitActive ? 'Yan Yana Bölünmüş Görünümü Kapat' : 'Yan Yana Böl (Split View)',
        subtitle: splitActive
          ? 'İkinci bölmeyi kapatıp tek sekme görünümüne dön'
          : 'İki sekmeyi yan yana aç ve boyutunu sürükleyerek ayarla',
        shortcut: 'Ctrl+Alt+V',
        keywords: ['split', 'böl', 'yan yana', 'side by side', 'zen', 'arc'],
        category: 'Görünüm',
        run: () => void toggleSplitViewAction()
      },
      ...(splitActive
        ? [
            {
              id: 'split-swap',
              title: 'Bölünmüş Sekmeleri Takas Et',
              subtitle: 'Sol ve sağ bölmedeki sekmelerin yerini değiştir',
              keywords: ['swap', 'takas', 'split'],
              category: 'Görünüm' as const,
              run: () => void swapSplitTabs()
            }
          ]
        : []),
      {
        id: 'reader-mode',
        title: 'Okuyucu Modunu Aç/Kapat',
        subtitle: 'Sayfayı reklamsız ve temiz okuma görünümüne al',
        shortcut: 'Alt+R',
        keywords: ['reader', 'oku', 'makale', 'defuddle'],
        category: 'Görünüm',
        run: () => void window.api.toggleReaderMode()
      },
      {
        id: 'tab-orientation',
        title: 'Sekme Yönünü Değiştir (Dikey / Yatay)',
        subtitle: 'Sekme çubuğunu sol kenar veya üst çubuk olarak değiştir',
        shortcut: 'Ctrl+Shift+O',
        keywords: ['dikey', 'yatay', 'vertical', 'horizontal', 'orientation'],
        category: 'Görünüm',
        run: () => void toggleTabOrientation()
      },
      {
        id: 'nitorel-marks-clip',
        title: "Sayfayı Nitorel Marks'a Kırp (.md)",
        subtitle: 'Aktif sayfayı Obsidian uyumlu Markdown olarak kaydet',
        shortcut: 'Ctrl+Shift+M',
        keywords: ['marks', 'clip', 'markdown', 'kırp', 'pkm'],
        category: 'Nitorel',
        run: () => void window.api.nitorelClip()
      },
      {
        id: 'nitorel-sidebar',
        title: 'Nitorel Yan Panelini Aç/Kapat (Dump / Marks / Day)',
        subtitle: 'Haftalık ajanda, Dump, Marks ve Day sekmeleri',
        shortcut: 'Ctrl+Shift+A',
        keywords: ['nitorel', 'dump', 'marks', 'day', 'ajanda', 'sidebar'],
        category: 'Nitorel',
        run: () => {
          viewManager.setSidebarState({ open: !viewManager.sidebarViewOpen })
        }
      },
      {
        id: 'nitorel-profile',
        title: 'Nitorel Profilini Aç',
        subtitle: 'https://nitorel.com/profil sayfasını yeni sekmede aç',
        shortcut: 'Ctrl+Shift+N',
        keywords: ['profil', 'hesap', 'account', 'nitorel'],
        category: 'Nitorel',
        run: () =>
          void tabsService.create('https://nitorel.com/profil', { active: true, activate: true })
      },
      {
        id: 'glance-current',
        title: 'Aktif Sayfayı Glance ile Önizle',
        subtitle: 'Mevcut web sayfasını yüzen Glance penceresinde aç (veya Alt+Tık)',
        keywords: ['glance', 'peek', 'önizle', 'zen'],
        category: 'Araçlar',
        run: () => {
          if (/^https?:\/\//i.test(activeUrl)) openGlancePreview(activeUrl)
        }
      },
      {
        id: 'new-tab',
        title: 'Yeni Sekme (Araştırma Masası)',
        subtitle: 'Aktif çalışma alanında yeni sekme aç',
        shortcut: 'Ctrl+T',
        keywords: ['yeni', 'tab', 'sekme'],
        category: 'Sekme',
        run: () => tabsService.openNewTabPage()
      },
      {
        id: 'duplicate-tab',
        title: 'Aktif Sekmeyi Çoğalt',
        subtitle: 'Mevcut sekmenin kopyasını aç',
        keywords: ['çoğalt', 'duplicate', 'kopyala'],
        category: 'Sekme',
        run: () => {
          if (activeUrl) void tabsService.create(activeUrl, { active: true, activate: true })
        }
      },
      {
        id: 'pin-tab',
        title: active?.pinned ? 'Sekme Sabitlemesini Kaldır' : 'Aktif Sekmeyi Sabitle',
        subtitle: 'Sabit sekmeler tüm çalışma alanlarında görünür',
        keywords: ['pin', 'sabitle', 'essentials'],
        category: 'Sekme',
        run: async () => {
          if (!active) return
          if (active.pinned) await active.unpin()
          else await active.pin()
        }
      },
      {
        id: 'screenshot',
        title: 'Ekran Görüntüsü Al (Görünür / Tüm Sayfa / Bölge)',
        subtitle: 'Panoya kopyala veya PNG olarak kaydet',
        shortcut: 'Ctrl+Shift+1',
        keywords: ['screenshot', 'ekran', 'görüntü', 'png'],
        category: 'Araçlar',
        run: () => toggleScreenshotModal()
      },
      {
        id: 'reading-list',
        title: 'Okuma Listesi ve Kalıcı Vurgular',
        subtitle: 'Çevrimdışı makaleler ve sarı vurgular',
        shortcut: 'Ctrl+Shift+B',
        keywords: ['okuma', 'vurgu', 'highlight', 'offline'],
        category: 'Araçlar',
        run: () => toggleReadingListModal()
      },
      {
        id: 'pip',
        title: 'Küçük Pencerede Oynat (PiP)',
        subtitle: 'Aktif sayfadaki videoyu yüzen pencereye al',
        keywords: ['pip', 'video', 'picture'],
        category: 'Araçlar',
        run: () => void window.api.togglePictureInPicture()
      },
      {
        id: 'incognito',
        title: 'Yeni Gizli Pencere Aç',
        subtitle: 'Bellek-içi geçici gizli oturum',
        shortcut: 'Ctrl+Shift+P',
        keywords: ['gizli', 'incognito', 'private'],
        category: 'Araçlar',
        run: () => void window.api.openIncognitoWindow()
      },
      {
        id: 'history',
        title: 'Tarama Geçmişi',
        subtitle: 'Ziyaret edilen sayfaları ara',
        shortcut: 'Ctrl+Y',
        keywords: ['geçmiş', 'history'],
        category: 'Araçlar',
        run: () => toggleHistoryModal()
      },
      {
        id: 'downloads',
        title: 'İndirilenler',
        subtitle: 'İndirme yöneticisini aç',
        shortcut: 'Ctrl+J',
        keywords: ['indir', 'downloads'],
        category: 'Araçlar',
        run: () => toggleDownloadsModal()
      },
      {
        id: 'find-in-page',
        title: 'Sayfada Bul',
        subtitle: 'Aktif sayfada metin ara',
        shortcut: 'Ctrl+F',
        keywords: ['bul', 'find', 'ara'],
        category: 'Araçlar',
        run: () => openFindInPage()
      },
      {
        id: 'print',
        title: 'Yazdır / PDF Olarak Kaydet',
        subtitle: 'Aktif sayfayı yazdır veya PDF çıkar',
        shortcut: 'Ctrl+P',
        keywords: ['yazdır', 'print', 'pdf'],
        category: 'Araçlar',
        run: () => printActivePage()
      },
      {
        id: 'shortcuts',
        title: 'Klavye Kısayolları Rehberi',
        subtitle: 'Tüm Nitorel Surf kısayollarını gör',
        shortcut: 'F1',
        keywords: ['kısayol', 'shortcut', 'yardım'],
        category: 'Araçlar',
        run: () => toggleShortcutsModal()
      },
      {
        id: 'password-autofill',
        title: 'Şifre Doldur / Kasa',
        subtitle:
          'Aktif HTTPS sayfa için şifre doldur, güçlü şifre üret veya iletişim profili uygula',
        shortcut: 'Ctrl+Shift+L',
        keywords: ['şifre', 'parola', 'password', 'autofill', 'kasa', 'doldur'],
        category: 'Araçlar',
        run: () => openPasswordAutofillModal()
      },
      {
        id: 'contact-profile-fill',
        title: 'İletişim Profilini Doldur',
        subtitle: 'Yerel ad, e-posta ve adres bilgilerini aktif HTTPS forma uygula',
        keywords: ['iletişim', 'profil', 'adres', 'form', 'autofill', 'contact'],
        category: 'Araçlar',
        run: () => void window.api.contactProfileFillActive()
      },
      {
        id: 'browser-migration-settings',
        title: 'Başka Tarayıcıdan Aktar & Şifre Kasası',
        subtitle: 'HTML yer imleri, CSV şifreler, şifreli yedek ve yerel iletişim profili',
        keywords: ['aktar', 'import', 'göç', 'chrome', 'brave', 'firefox', 'bitwarden', 'şifre'],
        category: 'Araçlar',
        run: () => void window.api.openSettings('passwords')
      },
      {
        id: 'settings',
        title: 'Ayarları Aç',
        subtitle: 'Nitorel, gizlilik, bellek tasarrufu ve görünüm ayarları',
        shortcut: 'Ctrl+,',
        keywords: ['ayar', 'settings', 'tercih'],
        category: 'Araçlar',
        run: () => void window.api.openSettings()
      }
    ]

    // Routing rules are exposed through the existing command palette, not a second overlay.
    const routing = $workspaceRoutingStore
    const currentHost = routingHost($routingActiveUrlStore)
    cmds.push({
      id: 'ws-routing-toggle',
      title: routing.enabled ? 'Otomatik Yönlendirmeyi Kapat' : 'Otomatik Yönlendirmeyi Aç',
      subtitle: `${routing.rules.length} kayıtlı kural · Yeni sekmeler için`,
      keywords: ['yönlendir', 'routing', 'kural', 'workspace'],
      category: 'Çalışma Alanı',
      run: () => setWorkspaceRoutingEnabled(!routing.enabled)
    })
    if (currentHost) {
      for (const ws of $workspacesStore.workspaces) {
        const existing = routing.rules.find((r) => r.host === currentHost)
        cmds.push({
          id: `ws-routing-add-${ws.id}`,
          title: `Yönlendir: ${currentHost} → ${ws.name}`,
          subtitle:
            existing?.workspaceId === ws.id
              ? 'Bu kural zaten kayıtlı'
              : 'Bu alan adı ve alt alan adlarını yeni sekmelerde otomatik taşı',
          keywords: ['yönlendir', 'routing', 'kural', 'ekle', ws.name, currentHost],
          category: 'Çalışma Alanı',
          run: () => saveWorkspaceRoute(currentHost, ws.id)
        })
      }
    }
    for (const rule of routing.rules) {
      const workspace = $workspacesStore.workspaces.find((w) => w.id === rule.workspaceId)
      cmds.push({
        id: `ws-routing-remove-${rule.host}`,
        title: `Yönlendirme Kuralını Sil: ${rule.host}`,
        subtitle: `Hedef: ${workspace?.name ?? 'Silinmiş çalışma alanı'}`,
        keywords: ['yönlendir', 'routing', 'kural', 'sil', rule.host],
        category: 'Çalışma Alanı',
        run: () => deleteWorkspaceRoute(rule.host)
      })
    }

    // Choose explicit existing tabs; never auto-import a tab from a different workspace.
    if (active && splitTabs.length < 3) {
      for (const tab of tabsService.tabs) {
        if (tab.id === active.id || tab.pinned || splitTabs.some((t) => t.id === tab.id)) continue
        if (getTabWorkspaceId($workspacesStore, tab.id) !== $workspacesStore.activeWorkspaceId)
          continue
        cmds.push({
          id: `split-add-${tab.id}`,
          title: `Bölmeye Ekle: ${tab.customTitle || tab.view.titleValue || tab.view.urlValue || 'Sekme'}`,
          subtitle: `${splitTabs.length + 2} bölmeli görünüm`,
          keywords: ['split', 'bölme', 'ekle', 'üçlü', 'dörtlü'],
          category: 'Görünüm',
          run: () => void addPane(tab.id)
        })
      }
    }

    // Independent session window: do not label ordinary shared tabs as isolated.
    for (const ws of $workspacesStore.workspaces) {
      cmds.push({
        id: `ws-session-${ws.id}`,
        title: `İzole Oturum Aç: ${ws.name}`,
        subtitle: 'Ayrı kalıcı web oturumu · bağımsız pencere',
        keywords: ['izole', 'oturum', 'session', 'profil', ws.name],
        category: 'Çalışma Alanı',
        run: () => void requestWorkspaceLock({ id: ws.id, name: ws.name, mode: 'open' })
      })
      if (/^https?:\/\//i.test(activeUrl)) {
        cmds.push({
          id: `ws-session-url-${ws.id}`,
          title: `Bu Sayfayı İzole Oturumda Aç: ${ws.name}`,
          subtitle: 'Bağlantıyı ayrı oturumda aç · mevcut sekmeye dokunma',
          keywords: ['izole', 'oturum', 'sayfa', 'session', ws.name],
          category: 'Çalışma Alanı',
          run: () =>
            void requestWorkspaceLock({ id: ws.id, name: ws.name, url: activeUrl, mode: 'open' })
        })
      }
      cmds.push({
        id: `ws-session-reset-${ws.id}`,
        title: `İzole Oturumu Temizle: ${ws.name}`,
        subtitle: 'Yalnız bu kapalı profilin site verileri · onay gerekir',
        keywords: ['izole', 'oturum', 'temizle', 'çerez', 'reset', ws.name],
        category: 'Çalışma Alanı',
        run: () => void requestWorkspaceLock({ id: ws.id, name: ws.name, mode: 'reset' })
      })
      cmds.push({
        id: `ws-session-lock-${ws.id}`,
        title: `İzole Oturum Kilidi: ${ws.name}`,
        subtitle: 'Uygulama parolası ekle, değiştir veya kaldır',
        keywords: ['izole', 'kilit', 'parola', 'profil', ws.name],
        category: 'Çalışma Alanı',
        run: () => void requestWorkspaceLock({ id: ws.id, name: ws.name, mode: 'manage' })
      })
    }
    // Dynamic workspace switch commands
    $workspacesStore.workspaces.forEach((ws, idx) => {
      cmds.push({
        id: `ws-switch-${ws.id}`,
        title: `Çalışma Alanı: ${ws.name}`,
        subtitle:
          ws.id === $workspacesStore.activeWorkspaceId
            ? 'Şu an aktif çalışma alanı'
            : `${ws.name} çalışma alanına geç`,
        shortcut: idx < 4 ? `Ctrl+Alt+${idx + 1}` : undefined,
        keywords: ['workspace', 'çalışma alanı', 'space', ws.name],
        category: 'Çalışma Alanı',
        run: () => switchToWorkspace(ws.id)
      })
    })

    if (active && !active.pinned) {
      const currentWs = getTabWorkspaceId($workspacesStore, active.id)
      for (const ws of $workspacesStore.workspaces) {
        if (ws.id === currentWs) continue
        cmds.push({
          id: `ws-move-${ws.id}`,
          title: `Aktif Sekmeyi Taşı: ${ws.name}`,
          subtitle: `Sekmeyi ${ws.name} çalışma alanına taşı ve oraya geç`,
          keywords: ['taşı', 'move', 'workspace', 'çalışma alanı', ws.name],
          category: 'Çalışma Alanı',
          run: () => {
            assignTabToWorkspace(active.id, ws.id)
            setActiveWorkspace(ws.id)
          }
        })
      }
    }

    cmds.push({
      id: 'ws-create',
      title: 'Yeni Çalışma Alanı Oluştur',
      subtitle: 'Sekmeleri ayırmak için yeni bir çalışma alanı ekle',
      keywords: ['workspace', 'yeni', 'alan', 'space'],
      category: 'Çalışma Alanı',
      run: () => {
        const nextNum = $workspacesStore.workspaces.length + 1
        const created = createNewWorkspace(`Alan ${nextNum}`, 'plum')
        if (created) switchToWorkspace(created.id)
      }
    })

    return cmds
  })

  const toggleScreenshotModal = () => {
    window.api.focusMainRenderer()
    const next = !screenshotModalOpen
    closeOverlayModals()
    screenshotModalOpen = next
  }

  const toggleShortcutsModal = () => {
    window.api.focusMainRenderer()
    const next = !shortcutsModalOpen
    closeOverlayModals()
    shortcutsModalOpen = next
  }

  const toggleReadingListModal = () => {
    window.api.focusMainRenderer()
    const next = !readingListModalOpen
    closeOverlayModals()
    readingListModalOpen = next
  }

  const openPasswordAutofillModal = () => {
    window.api.focusMainRenderer()
    const next = !passwordAutofillModalOpen
    closeOverlayModals()
    passwordAutofillModalOpen = next
  }

  const applyPageZoom = async (direction: 'in' | 'out' | 'reset') => {
    const view = tabsService.activeTab?.view
    const webContents = view?.webContents
    if (!view || !webContents) return
    if (direction === 'reset') {
      await webContents.setZoomFactor(1.0)
      return
    }
    const currZoom = view.zoomFactorValue || (await webContents.getZoomFactor()) || 1.0
    const nextZoom = direction === 'in' ? currZoom + 0.1 : currZoom - 0.1
    await webContents.setZoomFactor(nextZoom)
  }

  const printActivePage = () => {
    const webContents = tabsService.activeTab?.view?.webContents
    if (webContents) {
      void webContents.print()
    } else {
      window.print()
    }
  }

  // TODO: move into searchinput directly?
  const handleSearchInput = useDebounce((value: string) => {
    tabsService.activeTab?.view?.webContents.updatePageQuery(value)
  }, 100)

  // Listen for settings changes and apply color scheme
  onMount(() => {
    const unsubscribe = config.settings.subscribe((settings) => {
      const appStyle = settings?.app_style || 'light'
      document.documentElement.dataset.colorScheme = appStyle
      document.documentElement.style.colorScheme = appStyle
    })
    return unsubscribe
  })

  onMount(() => {
    let unsub
    wait(500).then(() => (unsub = prepareContextMenu(true)))
    return () => unsub?.()
  })
  onDestroy(
    debugMode.subscribe((v) => {
      window.LOG_DEBUG = v
    })
  )
  onMount(async () => {
    log.debug('Core component mounted')
    // Initialize tab orientation from saved config
    initializeTabOrientation()

    if (isWindows()) document.body.classList.add('os_windows')
    if (isMac()) document.body.classList.add('os_mac')
    if (isLinux()) document.body.classList.add('os_linux')

    const settings = config.settingsValue
    log.debug('User settings:', settings)

    await tabsService.ready

    unsubs.push(
      config.settings.subscribe((settings) => {
        const overrides = sanitizeShortcutOverrides(settings.shortcut_overrides)
        for (const action of editableActions) {
          const combo = overrides[action]
          if (combo) shortcutsManager.setCustomShortcut(ShortcutActions[action], combo)
          else shortcutsManager.resetShortcut(ShortcutActions[action])
        }
      })
    )

    // @ts-ignore
    window.setLogLevel = (level: LogLevel) => {
      setLogLevel(level)

      return level
    }

    shortcutsManager.registerHandler(ShortcutActions.TOGGLE_DEBUG_MODE, () => {
      debugMode.update((mode) => !mode)

      if ($debugMode) {
        log.info('Setting log to warn')
        setLogLevel('warn')
      } else {
        setLogLevel('verbose')
        log.info('Setting log to verbose')
      }

      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.NEW_TAB, () => {
      log.debug('Creating new tab (CMD+T)')

      if (
        viewManager.sidebarViewOpen &&
        [ViewType.NotebookHome, ViewType.Notebook].includes(
          viewManager.activeSidebarView?.typeValue
        )
      )
        viewManager.setSidebarState({ open: false })

      tabsService.openNewTabPage()

      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.CLOSE_TAB, () => {
      log.debug('Closing current tab (CMD+W)')

      const activeTab = tabsService.activeTab
      if (!activeTab) {
        log.error('No active tab')
        return true
      }

      tabsService.closeTab(activeTab.id, true)
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.REOPEN_CLOSED_TAB, () => {
      log.debug('Reopening last closed tab (CMD+Shift+T)')
      tabsService.reopenLastClosed()
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.EDIT_TAB_URL, () => {
      window.api.focusMainRenderer()
      // TODO: This should target the active wcv if it has a locationbar attached, not just the "active tab"
      activeTabNavigationBar.setIsEditingLocation(true)
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.FIND_IN_PAGE, () => {
      openFindInPage()
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.FIND_NEXT, () => {
      if (!findInPageOpen) return false
      findInPageBar?.findNext()
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.FIND_PREVIOUS, () => {
      if (!findInPageOpen) return false
      findInPageBar?.findPrevious()
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.FIND_NEXT_F3, () => {
      if (!findInPageOpen) return false
      findInPageBar?.findNext()
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.FIND_PREVIOUS_F3, () => {
      if (!findInPageOpen) return false
      findInPageBar?.findPrevious()
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.PRINT_PAGE, () => {
      printActivePage()
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.OPEN_HISTORY, () => {
      toggleHistoryModal()
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.OPEN_DOWNLOADS, () => {
      toggleDownloadsModal()
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.OPEN_TAB_SEARCH, () => {
      toggleTabSearchModal('')
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.OPEN_COMMAND_PALETTE, () => {
      toggleTabSearchModal('> ')
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.TOGGLE_COMPACT_MODE, () => {
      toggleCompactMode()
      compactSidebarRevealed = false
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.TOGGLE_SPLIT_VIEW, () => {
      void toggleSplitViewAction()
      return true
    })

    const workspaceSwitchActions = [
      ShortcutActions.SWITCH_WORKSPACE_1,
      ShortcutActions.SWITCH_WORKSPACE_2,
      ShortcutActions.SWITCH_WORKSPACE_3,
      ShortcutActions.SWITCH_WORKSPACE_4
    ]
    workspaceSwitchActions.forEach((action, idx) => {
      shortcutsManager.registerHandler(action, () => {
        switchToWorkspaceByIndex(idx)
        return true
      })
    })

    shortcutsManager.registerHandler(ShortcutActions.NEW_INCOGNITO_WINDOW, () => {
      void window.api.openIncognitoWindow()
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.TOGGLE_READER_MODE, () => {
      void window.api.toggleReaderMode()
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.OPEN_SCREENSHOT, () => {
      toggleScreenshotModal()
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.OPEN_SHORTCUTS, () => {
      toggleShortcutsModal()
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.OPEN_READING_LIST, () => {
      toggleReadingListModal()
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.AUTOFILL_PASSWORD, () => {
      void window.api.passwordVaultTriggerAutofill()
      return true
    })

    const onOpenPasswordAutofillEvent = () => openPasswordAutofillModal()
    window.addEventListener('surf:open-password-autofill', onOpenPasswordAutofillEvent)
    unsubs.push(() =>
      window.removeEventListener('surf:open-password-autofill', onOpenPasswordAutofillEvent)
    )

    const onOpenDownloadsEvent = () => toggleDownloadsModal()
    window.addEventListener('surf:open-downloads', onOpenDownloadsEvent)
    unsubs.push(() => window.removeEventListener('surf:open-downloads', onOpenDownloadsEvent))

    const onOpenScreenshotEvent = () => toggleScreenshotModal()
    window.addEventListener('surf:open-screenshot', onOpenScreenshotEvent)
    unsubs.push(() => window.removeEventListener('surf:open-screenshot', onOpenScreenshotEvent))

    const onSwitchWorkspaceEvent = (event: Event) => {
      const wsId = (event as CustomEvent<string>).detail
      if (wsId) switchToWorkspace(wsId)
    }
    window.addEventListener('surf:switch-workspace', onSwitchWorkspaceEvent)
    unsubs.push(() => window.removeEventListener('surf:switch-workspace', onSwitchWorkspaceEvent))

    const onOpenGlanceEvent = (event: Event) => {
      const targetUrl = (event as CustomEvent<string>).detail
      if (targetUrl) openGlancePreview(targetUrl)
    }
    window.addEventListener('surf:open-glance', onOpenGlanceEvent)
    unsubs.push(() => window.removeEventListener('surf:open-glance', onOpenGlanceEvent))

    unsubs.push(
      keyboardManager.register('Escape', () => {
        if (
          historyModalOpen ||
          downloadsModalOpen ||
          tabSearchModalOpen ||
          screenshotModalOpen ||
          shortcutsModalOpen ||
          siteCustomizationOpen ||
          workspaceLockRequest !== null ||
          readingListModalOpen ||
          passwordAutofillModalOpen ||
          syncEncryptionOpen ||
          glanceUrl !== null
        ) {
          closeOverlayModals()
          return true
        }
        if (!findInPageOpen) return false
        findInPageBar?.clearAndClose()
        return true
      })
    )

    if (window.preloadEvents?.onFindInPage) {
      unsubs.push(window.preloadEvents.onFindInPage(() => openFindInPage()))
    }
    if (window.preloadEvents?.onPrintActivePage) {
      unsubs.push(window.preloadEvents.onPrintActivePage(() => printActivePage()))
    }
    if (window.preloadEvents?.onPageZoom) {
      unsubs.push(window.preloadEvents.onPageZoom((dir) => void applyPageZoom(dir)))
    }
    if (window.preloadEvents?.onOpenHistory) {
      unsubs.push(window.preloadEvents.onOpenHistory(() => toggleHistoryModal()))
    }
    if (window.preloadEvents?.onOpenDownloads) {
      unsubs.push(window.preloadEvents.onOpenDownloads(() => toggleDownloadsModal()))
    }
    if (window.preloadEvents?.onOpenTabSearch) {
      unsubs.push(window.preloadEvents.onOpenTabSearch(() => toggleTabSearchModal('')))
    }
    if (window.preloadEvents?.onOpenCommandPalette) {
      unsubs.push(window.preloadEvents.onOpenCommandPalette(() => toggleTabSearchModal('> ')))
    }
    if (window.preloadEvents?.onOpenGlance) {
      unsubs.push(window.preloadEvents.onOpenGlance((url) => openGlancePreview(url)))
    }
    if (window.preloadEvents?.onZenModeChanged) {
      unsubs.push(
        window.preloadEvents.onZenModeChanged((active) => {
          zenMode = active
          if (compactHideTimer) clearTimeout(compactHideTimer)
          compactHideTimer = null
          compactSidebarRevealed = false
          if (active) {
            closeOverlayModals()
            findInPageOpen = false
          }
        })
      )
    }
    if (window.preloadEvents?.onToggleCompactMode) {
      unsubs.push(
        window.preloadEvents.onToggleCompactMode(() => {
          toggleCompactMode()
          compactSidebarRevealed = false
        })
      )
    }
    if (window.preloadEvents?.onToggleSplitView) {
      unsubs.push(window.preloadEvents.onToggleSplitView(() => void toggleSplitViewAction()))
    }
    if (window.preloadEvents?.onSwitchWorkspaceIndex) {
      unsubs.push(
        window.preloadEvents.onSwitchWorkspaceIndex((idx) => switchToWorkspaceByIndex(idx))
      )
    }
    if (window.preloadEvents?.onStartScreenshotPicker) {
      unsubs.push(window.preloadEvents.onStartScreenshotPicker(() => toggleScreenshotModal()))
    }
    if (window.preloadEvents?.onOpenCheatSheet) {
      unsubs.push(window.preloadEvents.onOpenCheatSheet(() => toggleShortcutsModal()))
    }
    if (window.preloadEvents?.onOpenReadingList) {
      unsubs.push(window.preloadEvents.onOpenReadingList(() => toggleReadingListModal()))
    }
    if (window.preloadEvents?.onPasswordSavePrompt) {
      unsubs.push(
        window.preloadEvents.onPasswordSavePrompt((prompt) => {
          passwordSavePrompt = prompt
        })
      )
    }
    if (window.preloadEvents?.onPasswordOpenPopover) {
      unsubs.push(
        window.preloadEvents.onPasswordOpenPopover(() => {
          window.api.focusMainRenderer()
          closeOverlayModals()
          passwordAutofillModalOpen = true
        })
      )
    }

    const tabSwitchActions = [
      ShortcutActions.SWITCH_TO_TAB_1,
      ShortcutActions.SWITCH_TO_TAB_2,
      ShortcutActions.SWITCH_TO_TAB_3,
      ShortcutActions.SWITCH_TO_TAB_4,
      ShortcutActions.SWITCH_TO_TAB_5,
      ShortcutActions.SWITCH_TO_TAB_6,
      ShortcutActions.SWITCH_TO_TAB_7,
      ShortcutActions.SWITCH_TO_TAB_8,
      ShortcutActions.SWITCH_TO_TAB_9
    ]

    tabSwitchActions.forEach((action, index) => {
      shortcutsManager.registerHandler(action, () => {
        const tabIndex = index
        const tabs = tabsService.tabs

        if (tabs.length > tabIndex) {
          const targetTab = tabs[tabIndex]
          log.debug(`Switching to tab ${tabIndex + 1} (${targetTab.id})`)
          tabsService.setActiveTab(targetTab.id, true)
        }
        return true
      })
    })

    //shortcutsManager.registerHandler(ShortcutActions.SWITCH_TO_LAST_TAB, () => {
    //  const tabs = tabsService.tabs
    //  if (tabs.length > 0) {
    //    const lastTab = tabs.at(-1)
    //    log.debug(`Switching to last tab (${lastTab.id})`)
    //    tabsService.setActiveTab(lastTab.id, true)
    //  }
    //  return true
    //})

    shortcutsManager.registerHandler(ShortcutActions.TOGGLE_SIDEBAR, () => {
      if (
        [ViewType.NotebookHome, ViewType.Notebook].includes(tabsService.activeTab?.view?.typeValue)
      ) {
        tabsService.delete(tabsService.activeTabIdValue)
      }
      viewManager.setSidebarState({ open: !viewManager.sidebarViewOpen })
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.TOGGLE_TAB_ORIENTATION, () => {
      log.debug('Toggling tab orientation (CMD+O)')
      toggleTabOrientation().catch((error) => {
        log.error('Failed to toggle tab orientation:', error)
      })
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.INCREASE_PAGE_ZOOM, async () => {
      log.debug('Increasing page zoom')
      await applyPageZoom('in')
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.DECREASE_PAGE_ZOOM, async () => {
      log.debug('Decreasing page zoom')
      await applyPageZoom('out')
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.RESET_PAGE_ZOOM, async () => {
      log.debug('Reset page zoom')
      await applyPageZoom('reset')
      return true
    })

    unsubs.push(handlePreloadEvents())

    try {
      await checkAndCreateDemoItems()
    } catch (err) {
      log.error('Error creating demo items:', err)
    }
    // cleanup temporary resources created for chat
    await resourceManager.deleteResourcesByTags([ResourceTag.createdForChat(true)])

    wait(500).then(() => {
      if (tabsService.tabs.length <= 0) {
        tabsService.openNewTabPage()
      }
    })
  })

  onDestroy(() => {
    if (compactHideTimer) clearTimeout(compactHideTimer)
    log.debug('Core component destroyed')
    unsubs.forEach((unsub) => unsub())
    viewManager.onDestroy()
    tabsService.onDestroy()
    browser.onDestroy()
    ai.onDestroy()
  })

  $inspect(tabsService.tabs).with((...e) => {
    log.debug('tabs changed:', e)
  })

  $inspect(tabsService.activeTab).with((...e) => {
    log.debug('active tab changed:', e)
  })

  $inspect(tabsService.activatedTabs).with((...e) => {
    log.debug('activated tabs changed:', e)
  })
</script>

<svelte:window onkeydown={handleCoreKeyDown} />

<div
  class="main"
  class:zen-mode={zenMode}
  class:vertical-layout={$tabOrientation === TabOrientation.Vertical}
>
  {#if zenMode}
    <div class="zen-exit-bar">
      <button type="button" onclick={exitZenMode} aria-label="Zen modundan çık">
        Zen modundan çık <kbd>Esc</kbd>
      </button>
    </div>
  {/if}
  {#if !zenMode && compactTopBarHidden}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="compact-top-edge"
      style:--ws-accent={WORKSPACE_COLORS[activeWorkspace?.color ?? 'amber'].hex}
      title="Sekme çubuğunu göster (Kompakt Mod: Ctrl+Alt+C)"
      onmouseenter={revealCompactSidebar}
      onclick={revealCompactSidebar}
    ></div>
  {/if}
  {#if !zenMode && ($tabOrientation === TabOrientation.Horizontal || !isMac())}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="app-bar"
      class:vertical-layout={$tabOrientation === TabOrientation.Vertical}
      class:compact-hidden={compactTopBarHidden}
      onmouseenter={() => {
        if ($tabOrientation === TabOrientation.Horizontal) revealCompactSidebar()
      }}
      onmouseleave={() => {
        if ($tabOrientation === TabOrientation.Horizontal) scheduleHideCompactSidebar()
      }}
    >
      <div class="tabs">
        {#if !isMac()}
          <div class="windows-menu-button">
            <Button onclick={window.api.showAppMenuPopup} square size="md">
              <Icon name="menu" size="1.1em" />
            </Button>
          </div>
        {/if}
        {#if $tabOrientation === TabOrientation.Horizontal}
          <TabsListWrapper orientation={$tabOrientation} />
        {/if}

        {#if !isMac()}
          <AltWindowControls />
        {/if}
      </div>
    </div>
  {/if}

  <main
    bind:this={mainLayoutElement}
    class:vertical-layout={$tabOrientation === TabOrientation.Vertical}
  >
    {#if !zenMode && $tabOrientation === TabOrientation.Vertical}
      {#if $compactModeStore.enabled}
        <button
          type="button"
          class="compact-hover-edge"
          aria-label="Kenar çubuğunu göster"
          style:--ws-accent={WORKSPACE_COLORS[activeWorkspace?.color ?? 'amber'].hex}
          onmouseenter={revealCompactSidebar}
          onmouseleave={scheduleHideCompactSidebar}
          onclick={revealCompactSidebar}
        >
          <span class="compact-edge-pill"></span>
        </button>

        {#if compactSidebarRevealed && mainLayoutElement}
          <FloatingSidebar
            anchor={mainLayoutElement}
            onenter={revealCompactSidebar}
            onleave={scheduleHideCompactSidebar}
            onclose={() => {
              if (compactHideTimer) clearTimeout(compactHideTimer)
              compactHideTimer = null
              compactSidebarRevealed = false
            }}
            onpin={() => {
              if (compactHideTimer) clearTimeout(compactHideTimer)
              compactHideTimer = null
              compactSidebarRevealed = false
              toggleCompactMode()
            }}
          />
        {/if}
      {:else}
        <div class="vertical-tabs-container">
          <TabsListWrapper orientation={$tabOrientation} />
        </div>
      {/if}
    {/if}

    <div class="tab-view">
      {#if activeTabView}
        <NavigationBar
          bind:this={activeTabNavigationBar}
          view={activeTabView}
          onsearchinput={handleSearchInput}
          tab={tabsService.activeTab}
        >
          {#snippet leftChildren()}
            <Button
              size="md"
              square
              class="sidebar-toggle-btn"
              active={$compactModeStore.enabled}
              title={$compactModeStore.enabled
                ? 'Kenar çubuğunu göster (Ctrl+Alt+C)'
                : 'Kenar çubuğunu gizle (Ctrl+Alt+C)'}
              aria-label={$compactModeStore.enabled
                ? 'Kenar çubuğunu göster'
                : 'Kenar çubuğunu gizle'}
              onclick={() => {
                toggleCompactMode()
                compactSidebarRevealed = false
              }}
            >
              <Icon name="sidebar.left" size="1.2em" />
            </Button>
          {/snippet}
          {#snippet rightChildren()}
            {#if $compactModeStore.enabled}
              <button
                type="button"
                class="nav-pill-btn compact-pill"
                title="Kompakt Mod aktif — çıkmak için tıkla (Ctrl+Alt+C)"
                onclick={() => {
                  toggleCompactMode()
                  compactSidebarRevealed = false
                }}
              >
                Odak
              </button>
            {/if}
            {#if splitActive}
              <button
                type="button"
                class="nav-pill-btn split-pill"
                title="Bölünmüş görünümü kapat (Ctrl+Alt+V)"
                onclick={() => closeSplitView()}
              >
                Bölünmüş ✕
              </button>
            {/if}
            <NitorelAccountButton sync={nitorelSync} />
          {/snippet}
        </NavigationBar>
        {#if bookmarksBarVisible}
          <BookmarksBar mode={deskConfig.bookmarks_bar_mode} onChangeMode={setBookmarksBarMode} />
        {/if}
        <FindInPageBar
          bind:this={findInPageBar}
          view={activeTabView}
          open={findInPageOpen}
          onClose={() => {
            findInPageOpen = false
          }}
        />
      {/if}
      <div
        class="tab-contents"
        class:split-active={splitActive}
        class:multi-split={multiSplit}
        class:dragging-split={draggingSplitDivider}
        style:--split-ratio={`${$splitViewStore.ratio}%`}
        bind:this={tabContentsElement}
      >
        {#each tabsService.tabs as tab, idx (tab.id)}
          {#if tabsService.activatedTabs.includes(tab.id) || (splitActive && splitTabs.some((t) => t.id === tab.id))}
            {@const isPrimary = tabsService.activeTab?.id === tab.id}
            {@const paneIndex = isPrimary ? 0 : splitTabs.findIndex((t) => t.id === tab.id) + 1}
            {@const isSecondary = splitActive && !isPrimary && paneIndex > 0}
            {@const geometry = splitPaneGeometry(paneIndex, splitPaneCount)}
            <div
              class="tab-slot"
              class:primary-split={splitActive && isPrimary}
              class:secondary-split={isSecondary}
              class:multi-pane={multiSplit && (isPrimary || isSecondary)}
              style:--pane-x={geometry.x}
              style:--pane-y={geometry.y}
              style:--pane-width={geometry.width}
              style:--pane-height={geometry.height}
            >
              {#if multiSplit && (isPrimary || isSecondary)}
                <div class="multi-pane-bar">
                  <span title={tab.view.urlValue || ''}
                    >{paneIndex + 1} · {tab.customTitle || tab.view.titleValue || 'Sekme'}</span
                  >
                  {#if isSecondary}
                    <button
                      type="button"
                      title="Ana görünümde aç"
                      aria-label="Sekmeyi büyüt"
                      onclick={() => {
                        closeSplitView()
                        void tabsService.setActiveTab(tab.id, true)
                      }}>↗</button
                    >
                    <button
                      type="button"
                      title="Bölmeyi kaldır (sekme açık kalır)"
                      aria-label="Bölmeyi kaldır"
                      onclick={() => removeSplitTab(tab.id)}>×</button
                    >
                  {:else}
                    <button
                      type="button"
                      title="Bölünmüş görünümü kapat"
                      aria-label="Bölünmüş görünümü kapat"
                      onclick={() => closeSplitView()}>×</button
                    >
                  {/if}
                </div>
              {/if}
              <WebContentsView
                view={tabsService.tabs[idx].view}
                active={isPrimary || isSecondary}
                location={ViewLocation.Tab}
              />
            </div>
          {/if}
        {/each}

        {#if splitActive && secondarySplitTab && !multiSplit}
          <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
          <div
            class="split-divider"
            role="separator"
            aria-orientation="vertical"
            aria-label="Bölünmüş görünüm boyutunu ayarla"
            title="Sürükleyerek boyutlandır · Çift tıkla %50 sıfırla"
            onmousedown={handleSplitDividerMouseDown}
            ondblclick={() => setSplitRatio(DEFAULT_SPLIT_RATIO)}
          ></div>

          <div class="split-secondary-bar">
            <span class="split-badge">Yan Sekme</span>
            <span class="split-title" title={secondarySplitTab.view.urlValue || ''}>
              {secondarySplitTab.customTitle ||
                secondarySplitTab.view.titleValue ||
                secondarySplitTab.view.urlValue ||
                'Sekme'}
            </span>
            <div class="split-bar-actions">
              <button
                type="button"
                class="split-bar-btn"
                title="Sol ve sağ sekmeyi takas et"
                onclick={() => void swapSplitTabs()}
              >
                ⇄ Takas
              </button>
              <button
                type="button"
                class="split-bar-btn"
                title="Bu sekmeyi ana görünüme büyüt"
                onclick={() => void promoteSplitToPrimary()}
              >
                Büyüt
              </button>
              <button
                type="button"
                class="split-bar-btn"
                title="Bölünmüş görünümü kapat (Ctrl+Alt+V)"
                onclick={() => closeSplitView()}
              >
                ✕
              </button>
            </div>
          </div>
        {/if}
      </div>
    </div>

    {#if splitDropEligible && splitDropBounds}
      <Overlay bounds={splitDropBounds}>
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
          class="split-drop-overlay"
          data-split-drop-overlay
          ondragover={(e) => handleSplitDragOver(e)}
          ondragleave={(e) => {
            if (e.currentTarget === e.target) splitDragHoverSide = null
          }}
          ondrop={(e) => void handleSplitDragDrop(e)}
        >
          {#if !splitActive}
            <div
              class="split-drop-zone"
              class:hovered={splitDragHoverSide === 'left'}
              data-split-drop-zone="left"
              ondragover={(e) => {
                e.stopPropagation()
                handleSplitDragOver(e, 'left')
              }}
              ondrop={(e) => void handleSplitDragDrop(e, 'left')}
            >
              <div class="split-drop-card">
                <span class="split-drop-label">Solda Bölünmüş Ekran</span>
                {#if splitDrag.current.title}
                  <span class="split-drop-title">{splitDrag.current.title}</span>
                {/if}
              </div>
            </div>
            <div
              class="split-drop-zone"
              class:hovered={splitDragHoverSide === 'right'}
              data-split-drop-zone="right"
              ondragover={(e) => {
                e.stopPropagation()
                handleSplitDragOver(e, 'right')
              }}
              ondrop={(e) => void handleSplitDragDrop(e, 'right')}
            >
              <div class="split-drop-card">
                <span class="split-drop-label">Sağda Bölünmüş Ekran</span>
                {#if splitDrag.current.title}
                  <span class="split-drop-title">{splitDrag.current.title}</span>
                {/if}
              </div>
            </div>
          {:else}
            <div
              class="split-drop-zone full"
              class:hovered={splitDragHoverSide !== null}
              data-split-drop-zone="right"
              ondragover={(e) => {
                e.stopPropagation()
                handleSplitDragOver(e, 'right')
              }}
              ondrop={(e) => void handleSplitDragDrop(e, 'right')}
            >
              <div class="split-drop-card">
                <span class="split-drop-label">Bölme Ekle ({splitPaneCount + 1}/4)</span>
                {#if splitDrag.current.title}
                  <span class="split-drop-title">{splitDrag.current.title}</span>
                {/if}
              </div>
            </div>
          {/if}
        </div>
      </Overlay>
    {/if}

    <AppSidebar hidden={zenMode} />
  </main>
  <HistoryModal
    open={historyModalOpen}
    onClose={() => {
      historyModalOpen = false
    }}
  />
  <DownloadsModal
    open={downloadsModalOpen}
    onClose={() => {
      downloadsModalOpen = false
    }}
  />
  <TabSearchModal
    open={tabSearchModalOpen}
    initialQuery={tabSearchInitialQuery}
    commands={paletteCommands}
    onClose={() => {
      tabSearchModalOpen = false
      tabSearchInitialQuery = ''
    }}
  />
  <GlanceModal
    url={glanceUrl}
    getPrimaryViewId={() => tabsService.activeTab?.view.id}
    onClose={() => {
      glanceUrl = null
    }}
    onPromoteToTab={(targetUrl) => {
      void tabsService.create(targetUrl, { active: true, activate: true })
    }}
    onOpenInSplit={(targetUrl) => {
      void openUrlInSplitView(targetUrl)
    }}
  />
  <ScreenshotModal
    open={screenshotModalOpen}
    capturePreview={() => activeTabView?.webContents?.capturePage('high') ?? Promise.resolve(null)}
    onClose={() => {
      screenshotModalOpen = false
    }}
  />
  <SiteCustomizationModal
    open={siteCustomizationOpen}
    url={siteCustomizationUrl}
    onClose={() => (siteCustomizationOpen = false)}
  />
  <ShortcutsModal
    open={shortcutsModalOpen}
    onClose={() => {
      shortcutsModalOpen = false
    }}
  />
  {#if syncEncryptionOpen}
    <SyncEncryptionModal
      captureState={captureSurfCloudState}
      onClose={() => (syncEncryptionOpen = false)}
    />
  {/if}
  {#if workspaceLockRequest}
    {#key workspaceLockRequest}
      <WorkspaceLockModal
        request={workspaceLockRequest}
        onClose={() => (workspaceLockRequest = null)}
      />
    {/key}
  {/if}
  <ReadingListModal
    open={readingListModalOpen}
    onClose={() => {
      readingListModalOpen = false
    }}
  />
  <PasswordAutofillModal
    open={passwordAutofillModalOpen}
    onClose={() => {
      passwordAutofillModalOpen = false
    }}
  />
  {#if passwordSavePrompt}
    <PasswordSaveBanner
      prompt={passwordSavePrompt}
      onDone={() => {
        passwordSavePrompt = null
      }}
    />
  {/if}
</div>

<style lang="scss">
  :global(html) {
    height: 100vh;
    width: 100vw;
    overflow: hidden;
    font-family: Inter, sans-serif;
    font-size: 16px;
  }

  .main {
    width: 100%;
    height: 100%;
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background: light-dark(var(--app-background), var(--app-background-dark));
    display: flex;
    flex-direction: column;

    &.vertical-layout {
      flex-direction: column;
      background: light-dark(var(--app-background), var(--app-background-dark));
    }
  }

  .app-bar {
    flex-shrink: 0;
    min-height: 40px;
    display: flex;
    align-items: center;

    :global(body.os_mac) & {
      padding-left: 5rem;
    }

    &.vertical-layout {
      min-height: 32px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 8px;
      app-region: drag;

      :global(body.os_mac) & {
        padding-left: 5rem;
      }
    }
  }

  .tabs {
    width: 100%;
    min-width: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 6px;
    app-region: drag;
    gap: 8px;
  }

  main {
    flex: 1;
    min-height: 0;
    display: flex;
    justify-content: unset;
    overflow: hidden;

    &.vertical-layout {
      flex: 1;
      display: flex;
      min-height: 0;
      justify-content: unset;
      overflow: hidden;
    }
  }

  .zen-exit-bar {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    flex: 0 0 26px;
    padding: 0 8px;
    app-region: no-drag;
    background: light-dark(#f7f2e8, #24211e);
    color: light-dark(#38342e, #f4efe5);

    button {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      border: 0;
      border-radius: 5px;
      padding: 3px 7px;
      font: inherit;
      font-size: 11px;
      color: inherit;
      background: transparent;
      cursor: pointer;
      app-region: no-drag;

      &:hover,
      &:focus-visible {
        background: light-dark(#e8ddcc, #423b34);
      }
    }

    kbd {
      font-size: 10px;
      opacity: 0.7;
    }
  }

  .main.zen-mode {
    main {
      flex: 1;
      min-height: 0;
      height: auto;
    }
    .tab-view > :global(nav.navbar) {
      display: none;
    }
    .split-secondary-bar {
      display: none;
    }
    .tab-slot.secondary-split {
      top: 0;
    }
  }

  .tab-view {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-width: 0;
    width: 100%;
    flex-grow: 0;
    flex-shrink: 1;
  }
  .tab-contents {
    flex: 1;
    min-height: 0;
    width: 100%;
    position: relative;
  }

  .overlay {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    pointer-events: none;
    z-index: 1000;
  }

  :global(:root) {
    --text: #5e5a53;
    --text-p3: rgb(94, 90, 83);
    --text-light: #6c6760;
    --background-dark: radial-gradient(
      143.56% 143.56% at 50% -43.39%,
      #f7f2e8 0%,
      #f7f2e8 50%,
      #e9e4db 100%
    );
    --background-dark-p3: radial-gradient(
      143.56% 143.56% at 50% -43.39%,
      rgb(247, 242, 232) 0%,
      rgb(247, 242, 232) 50%,
      rgb(233, 228, 219) 100%
    );
    --background-accent: #ffffff;
    --background-accent-p3: color(display-p3 1 1 1);
    --border-color: #e7e2d888;
    --outline-color: #e7e2d880;
    --primary: #4982a5;
    --primary-dark: #9f9b93;
    --green: #42728f;
    --red: #f24441;
    --orange: #c7843e;
    --border-width: 0.5px;
    --border-color: #75706960;
    --color-brand: #794448;
    --color-brand-muted: #794448ba;
    --color-brand-dark: #d07e87;

    --border-radius: 18px;
  }

  /// DRAG AND DROP
  :global(::view-transition-group(*)) {
    animation-duration: 170ms;
    animation-timing-function: ease;
  }

  :global(*[data-drag-preview]) {
    overflow: clip !important;
    position: fixed !important;
    top: 0 !important;
    left: 0 !important;

    pointer-events: none !important;
    user-select: none !important;

    width: var(--drag-width, auto);
    height: var(--drag-height, auto);
    opacity: 90%;
    box-shadow:
      0px 2px 3px 2px rgba(27, 23, 18, 0.045),
      0px 1px 4px 0px rgba(27, 23, 18, 0.145);

    transform-origin: center center !important;
    translate: var(--drag-offsetX, 0px) var(--drag-offsetY, 0px) 0px !important;
    transform: translate(-50%, -50%) scale(var(--drag-scale, 1)) rotate(var(--drag-tilt, 0)) !important;
    will-change: transform !important;

    transition:
      //translate 235ms cubic-bezier(0, 1.22, 0.73, 1.13),
     // translate 175ms cubic-bezier(0, 1, 0.73, 1.13),
      translate 235ms cubic-bezier(0, 1.22, 0.73, 1.13),
      transform 235ms cubic-bezier(0, 1.22, 0.73, 1.13),
      opacity 235ms cubic-bezier(0, 1.22, 0.73, 1.13),
      border 135ms cubic-bezier(0, 1.22, 0.73, 1.13),
      width 175ms cubic-bezier(0.4, 0, 0.2, 1),
      height 175ms cubic-bezier(0.4, 0, 0.2, 1) !important;

    // NOTE: Old ones kept for future tinkering
    /*transform-origin: center center;
    transform: translate(-50%, -50%) translate(var(--drag-offsetX, 0px), var(--drag-offsetY, 0px))
      scale(var(--drag-scale, 1)) scale(var(--drag-scaleX, 1), var(--drag-scaleY, 1))
      rotate(var(--drag-tilt, 0)) scale(var(--scale, 1)) !important;
    transition:
      transform 235ms cubic-bezier(0, 1.22, 0.73, 1.13),
      opacity 235ms cubic-bezier(0, 1.22, 0.73, 1.13),
      border 135ms cubic-bezier(0, 1.22, 0.73, 1.13) !important;*/
  }
  :global(body[data-dragging]:has([data-drag-target^='webview'])) {
    // NOTE: Only kinda works sometimes, still ahve to debug how/if we can reliably
    // have custom cursors during native dndn.
    //cursor: wait !important;
  }

  /* Necessary so that image & pdf view dont prevent dragging */
  :global(body[data-dragging] webview:not([data-drag-zone])) {
    pointer-events: none !important;
  }

  /* Necessary so that inputs dont go all janky wanky  */
  :global(body[data-dragging] input:not([data-drag-zone])) {
    pointer-events: none !important;
  }

  :global(.dragcula-drop-indicator) {
    --color: #4982a5;
    --dotColor: white;
    --inset: 3%;
    background: var(--color);
    transition:
      top 100ms cubic-bezier(0.2, 0, 0, 1),
      left 100ms cubic-bezier(0.2, 0, 0, 1);
  }

  /* Visual indicators for fine-grained drop positions */
  // :global(.dragcula-drop-indicator[data-drop-position='before']) {
  //   --color: #4d8ab2; /* Green for "before" */
  // }

  // :global(.dragcula-drop-indicator[data-drop-position='after']) {
  //   --color: #ff0000; /* Red for "after" */
  // }

  // :global(.dragcula-drop-indicator[data-drop-position='on']) {
  //   --color: #c2813c; /* Orange for "on" */
  // }
  :global(.dragcula-drop-indicator.dragcula-axis-vertical) {
    left: var(--inset);
    right: var(--inset);
    height: 2px;
    transform: translateY(-50%);
  }
  :global(.dragcula-drop-indicator.dragcula-axis-horizontal) {
    top: var(--inset);
    bottom: var(--inset);
    width: 2px;
    transform: translateX(-50%);
  }
  :global(.dragcula-drop-indicator.dragcula-axis-both) {
    left: 0;
    top: 0;
    width: 2px;
    height: 3rem;
    transform: translateY(-50%);
  }

  :global(.dragcula-drop-indicator.dragcula-axis-vertical::before) {
    content: '';
    position: absolute;
    top: 0;
    left: 0;
    transform: translate(-50%, calc(-50% + 1px));
    width: 7px;
    height: 7px;
    border-radius: 5px;
    background: var(--dotColor);
    border: 2px solid var(--color);
  }
  :global(.dragcula-drop-indicator.dragcula-axis-vertical::after) {
    content: '';
    position: absolute;
    top: 0;
    right: -6px;
    transform: translate(-50%, calc(-50% + 1px));
    width: 7px;
    height: 7px;
    border-radius: 5px;
    background: var(--dotColor);
    border: 2px solid var(--color);
  }
  :global(.dragcula-drop-indicator.dragcula-axis-horizontal::before) {
    content: '';
    position: absolute;
    bottom: 0;
    left: 0;
    transform: translate(calc(-50% + 1px), calc(-50% + 6px));
    width: 7px;
    height: 7px;
    border-radius: 50px;
    background: var(--dotColor);
    border: 2px solid var(--color);
  }
  :global(.dragcula-drop-indicator.dragcula-axis-horizontal::after) {
    content: '';
    position: absolute;
    top: -4px;
    left: 0;
    transform: translate(calc(-50% + 1px), calc(-50% + 6px));
    width: 7px;
    height: 7px;
    border-radius: 50px;
    background: var(--dotColor);
    border: 2px solid var(--color);
  }
  :global(.dragcula-drop-indicator.dragcula-axis-both::before) {
    content: '';
    position: absolute;
    bottom: 0;
    left: 0;
    transform: translate(calc(-50% + 1px), calc(-50% + 6px));
    width: 7px;
    height: 7px;
    border-radius: 50px;
    background: var(--dotColor);
    border: 2px solid var(--color);
  }
  :global(.dragcula-drop-indicator.dragcula-axis-both::after) {
    content: '';
    position: absolute;
    top: -4px;
    left: 0;
    transform: translate(calc(-50% + 1px), calc(-50% + 6px));
    width: 7px;
    height: 7px;
    border-radius: 50px;
    background: var(--dotColor);
    border: 2px solid var(--color);
  }

  :global([data-drag-zone][axis='vertical']) {
    // This is needed to prevent margin collapse when the first child has margin-top. Without this, it will move the container element instead.
    padding-top: 1px;
    //margin-top: -1px;
  }

  .windows-menu-button {
    app-region: no-drag;
  }

  .vertical-app-bar {
    height: 40px;
    min-height: 32px;
    background: light-dark(var(--app-background), var(--app-background-dark));
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 8px;
    app-region: drag;

    :global(body.os_mac) & {
      padding-left: 5rem;
    }

    .windows-menu-button {
      app-region: no-drag;
    }

    .mac-traffic-lights-spacer {
      width: 5rem;
      height: 100%;
    }
  }

  .vertical-main {
    flex: 1;
    display: flex;
    height: calc(100% - 32px);
    overflow: hidden;
  }

  .vertical-tabs-container {
    flex-shrink: 0;
    height: 100%;
  }

  .app-bar.compact-hidden {
    display: none;
  }

  .compact-top-edge {
    height: 6px;
    flex-shrink: 0;
    width: 100%;
    cursor: pointer;
    background: color-mix(in srgb, var(--ws-accent, #c9853e) 35%, transparent);
    opacity: 0.5;
    transition: opacity 120ms ease;

    &:hover {
      opacity: 1;
    }
  }

  .compact-hover-edge {
    padding: 0;
    border: 0;
    width: 10px;
    flex-shrink: 0;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    background: transparent;
    transition: background-color 120ms ease;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.06), rgba(255, 255, 255, 0.08));
    }

    .compact-edge-pill {
      width: 3px;
      height: 44px;
      border-radius: 999px;
      background: var(--ws-accent, #c9853e);
      opacity: 0.72;
    }
  }

  .nav-pill-btn {
    padding: 3px 9px;
    border-radius: 999px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(255, 255, 255, 0.18));
    background: light-dark(rgba(201, 133, 62, 0.14), rgba(201, 133, 62, 0.24));
    color: light-dark(#8b4f12, #f4c892);
    font-size: 0.72rem;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
    app-region: no-drag;

    &:hover {
      filter: brightness(1.06);
    }

    &.split-pill {
      background: light-dark(rgba(73, 130, 165, 0.15), rgba(73, 130, 165, 0.26));
      color: light-dark(#2a5d7d, #9fd0ec);
    }
  }

  .tab-slot {
    position: absolute;
    inset: 0;

    &.primary-split {
      right: auto;
      width: var(--split-ratio, 50%);
    }

    &.secondary-split {
      left: calc(var(--split-ratio, 50%) + 6px);
      top: 34px;
      right: 0;
      bottom: 0;
      width: auto;
      height: auto;
    }
  }

  .multi-split .tab-slot.multi-pane {
    left: var(--pane-x);
    top: calc(var(--pane-y) + 34px);
    right: auto;
    bottom: auto;
    width: var(--pane-width);
    height: calc(var(--pane-height) - 34px);
  }
  .multi-pane-bar {
    position: absolute;
    z-index: 36;
    top: -34px;
    left: 0;
    right: 0;
    height: 34px;
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 0 8px;
    box-sizing: border-box;
    background: light-dark(var(--nt-paper, #fbf6ec), #1f1c19);
    color: light-dark(var(--nt-ink, #1b1712), #f4eee3);
    border-bottom: 1px solid light-dark(#1b171222, #ffffff22);
    app-region: no-drag;
  }
  .multi-pane-bar span {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: 12px;
  }
  .multi-pane-bar button {
    color: inherit;
    background: transparent;
    border: 0;
    border-radius: 5px;
    width: 26px;
    height: 26px;
    cursor: pointer;
  }
  .multi-pane-bar button:hover {
    background: light-dark(#1b171212, #ffffff16);
  }
  .multi-pane-bar button:focus-visible {
    outline: 2px solid #c9853e;
  }

  .split-divider {
    position: absolute;
    top: 0;
    bottom: 0;
    left: var(--split-ratio, 50%);
    width: 6px;
    z-index: 40;
    cursor: col-resize;
    background: light-dark(rgba(27, 23, 18, 0.12), rgba(255, 255, 255, 0.14));
    transition: background-color 120ms ease;

    &:hover,
    .dragging-split & {
      background: light-dark(#c9853e, #d4924d);
    }
  }

  .split-secondary-bar {
    position: absolute;
    top: 0;
    left: calc(var(--split-ratio, 50%) + 6px);
    right: 0;
    height: 34px;
    z-index: 35;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 10px;
    background: light-dark(var(--nt-paper, #fbf6ec), #1f1c19);
    color: light-dark(var(--nt-ink, #1b1712), #f4eee3);
    border-bottom: 1px solid light-dark(rgba(27, 23, 18, 0.12), rgba(255, 255, 255, 0.12));
  }

  .split-badge {
    font-size: 0.68rem;
    font-weight: 700;
    padding: 2px 7px;
    border-radius: 999px;
    background: light-dark(rgba(73, 130, 165, 0.16), rgba(73, 130, 165, 0.28));
    color: light-dark(#2a5d7d, #9fd0ec);
    flex-shrink: 0;
  }

  .split-title {
    flex: 1;
    min-width: 0;
    font-size: 0.78rem;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .split-bar-actions {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  .split-bar-btn {
    padding: 3px 8px;
    border-radius: 6px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.14), rgba(255, 255, 255, 0.16));
    background: transparent;
    color: inherit;
    font-size: 0.72rem;
    font-weight: 600;
    cursor: pointer;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.07), rgba(255, 255, 255, 0.1));
    }
  }

  :global(.split-drop-overlay) {
    position: fixed;
    inset: 0;
    display: flex;
    gap: 10px;
    padding: 12px;
    box-sizing: border-box;
    background: light-dark(rgba(251, 246, 236, 0.32), rgba(20, 17, 13, 0.36));
    font-family: 'Inter', system-ui, sans-serif;
  }

  :global(.split-drop-zone) {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 16px;
    border: 2px dashed light-dark(rgba(27, 23, 18, 0.32), rgba(244, 233, 215, 0.32));
    background: light-dark(rgba(251, 246, 236, 0.55), rgba(34, 30, 25, 0.55));
    transition:
      background-color 110ms ease,
      border-color 110ms ease,
      box-shadow 110ms ease;
  }

  :global(.split-drop-zone.hovered) {
    border-style: solid;
    border-color: light-dark(#1b1712, #f2c48d);
    background: light-dark(rgba(242, 196, 141, 0.42), rgba(242, 196, 141, 0.2));
    box-shadow: 0 6px 24px rgba(27, 23, 18, 0.18);
  }

  :global(.split-drop-card) {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    max-width: 280px;
    padding: 12px 18px;
    border-radius: 12px;
    border: 1.5px solid light-dark(#1b1712, rgba(244, 233, 215, 0.55));
    background: light-dark(#fbf6ec, #24201a);
    color: light-dark(#1b1712, #f7f2e8);
    box-shadow: 0 3px 0 light-dark(#1b1712, rgba(0, 0, 0, 0.5));
    pointer-events: none;
    text-align: center;
  }

  :global(.split-drop-label) {
    font-size: 0.86rem;
    font-weight: 700;
  }

  :global(.split-drop-title) {
    font-size: 0.74rem;
    opacity: 0.78;
    max-width: 240px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
</style>
