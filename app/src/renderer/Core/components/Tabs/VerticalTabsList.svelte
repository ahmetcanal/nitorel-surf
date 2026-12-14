<script lang="ts">
  import { useTabs, type TabItem } from '@deta/services/tabs'
  import { useBrowser } from '@deta/services/browser'
  import { useNotebookManager } from '@deta/services/notebooks'
  import type { SurfCollectionItem } from '@deta/services/ipc'
  import VerticalPinnedTab from './VerticalPinnedTab.svelte'
  import VerticalUnpinnedTab from './VerticalUnpinnedTab.svelte'
  import SidebarCollectionsTree from './SidebarCollectionsTree.svelte'
  import { isMac, useDebounce } from '@deta/utils'
  import {
    calculateVerticalTabLayout,
    measureContainerHeight,
    needsVerticalScrolling
  } from './TabsList/verticalTabsLayout.svelte'
  import type { VerticalLayoutCalculation } from './types'
  import { onMount, onDestroy, tick } from 'svelte'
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

  const WIDTH_STORAGE_KEY = 'nitorel-vertical-sidebar-width'
  const PINNED_COLUMN_OPTIONS: readonly PinnedGridColumns[] = [4, 5, 6]

  const tabsService = useTabs()
  const browser = useBrowser()
  const notebookManager = useNotebookManager()

  let containerElement: HTMLDivElement
  let scrollContainerElement: HTMLDivElement
  let filterInputElement: HTMLInputElement | undefined = $state()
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

  const dnd = createTabsDragAndDrop(tabsService)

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
  const allUnpinnedTabs = $derived(tabsService.tabs.filter((t) => !t.pinned))
  const pinnedTabs = $derived(allPinnedTabs.filter(matchesTabFilter))
  const unpinnedTabs = $derived(allUnpinnedTabs.filter(matchesTabFilter))
  const activeUrl = $derived(tabsService.activeTab?.view?.urlValue ?? '')
  const activeTitle = $derived(
    tabsService.activeTab?.customTitle || tabsService.activeTab?.view?.titleValue || ''
  )
  const localNotebooks = $derived(notebookManager.sortedNotebooks ?? [])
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

  const handleOpenCollectionLink = (item: SurfCollectionItem, newTab: boolean) => {
    if (!item.url) return
    if (!newTab) {
      const normalized = stripTrailingSlashes(item.url)
      const existingTab = tabsService.tabs.find(
        (t) => stripTrailingSlashes(t.view?.urlValue ?? '') === normalized
      )
      if (existingTab) {
        tabsService.setActiveTab(existingTab.id)
        return
      }
    }
    void browser.navigateToUrl(item.url, { target: newTab ? 'tab' : 'active_tab' })
  }

  const handlePinCollectionLink = async (item: SurfCollectionItem) => {
    if (!item.url) return
    const normalized = stripTrailingSlashes(item.url)
    let tab = tabsService.tabs.find(
      (t) => stripTrailingSlashes(t.view?.urlValue ?? '') === normalized
    )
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
    const activeIsBlank = activeUrl === 'surf://surf/notebook'
    let usedActiveBlank = false
    for (const item of items) {
      if (!item.url) continue
      const key = stripTrailingSlashes(item.url)
      if (seen.has(key)) continue
      seen.add(key)

      const existing = tabsService.tabs.find(
        (t) => stripTrailingSlashes(t.view?.urlValue ?? '') === key
      )
      if (existing) {
        if (!usedActiveBlank) {
          tabsService.setActiveTab(existing.id)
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

  const handleOpenLocalNotebook = (notebookId: string, newTab: boolean) => {
    const url =
      notebookId === 'drafts' ? 'surf://surf/notebook/drafts' : `surf://surf/notebook/${notebookId}`
    void browser.navigateToUrl(url, { target: newTab ? 'tab' : 'active_tab' })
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

  onMount(() => {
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
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        filterInputElement?.focus()
        filterInputElement?.select()
      }
    }

    tick().then(() => updateHeight())
    window.addEventListener('resize', handleResize)
    window.addEventListener('keydown', handleGlobalKeydown)

    const resizeObserver = new ResizeObserver(() => {
      handleResize()
    })
    if (containerElement) {
      resizeObserver.observe(containerElement)
    }

    return () => {
      window.removeEventListener('resize', handleResize)
      window.removeEventListener('keydown', handleGlobalKeydown)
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
        placeholder="Sekme, koleksiyon veya yer imi ara…"
        aria-label="Sekme, koleksiyon veya yer imi ara"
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
          aria-label="Aramayı temizle"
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
      aria-label="Sabit sekmeler"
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
          <span>Sabit Sekmeler</span>
          {#if allPinnedTabs.length > 0}
            <span class="section-count" data-pinned-count>{allPinnedTabs.length}</span>
          {/if}
        </span>

        <div class="grid-density" role="group" aria-label="Sabit sekme sütun sayısı">
          {#each PINNED_COLUMN_OPTIONS as cols (cols)}
            <button
              type="button"
              class="density-btn"
              class:active={uiState.pinnedGridColumns === cols}
              title={`Satırda ${cols} sabit sekme`}
              aria-pressed={uiState.pinnedGridColumns === cols}
              onclick={() => persistUiState({ ...uiState, pinnedGridColumns: cols })}
            >
              {cols}
            </button>
          {/each}
        </div>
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
          title={canPinActiveTab ? 'Etkin sekmeyi sabitle' : 'Yeni sekme aç'}
          aria-label={canPinActiveTab ? 'Etkin sekmeyi sabitle' : 'Yeni sekme aç'}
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
            placeholder="Sabit sekme adı…"
            maxlength="80"
            aria-label="Sabit sekme adını düzenle"
            onkeydown={(e) => {
              if (e.key === 'Escape') cancelRenamePinnedTab()
            }}
          />
          <button type="submit" class="mini-save" title="Kaydet">✓</button>
          <button type="button" class="mini-cancel" title="İptal" onclick={cancelRenamePinnedTab}>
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
    <section class="tabs-section" aria-label="Açık sekmeler">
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
          <span>Açık Sekmeler</span>
          <span class="section-dot" aria-hidden="true">·</span>
          <span class="open-count" data-unpinned-count>{allUnpinnedTabs.length}</span>
        </span>
      </header>

      <div
        class="ungrouped-tabs"
        axis="vertical"
        use:HTMLAxisDragZone.action={{
          accepts: dnd.acceptUnpinnedReorderDrag
        }}
        onDrop={dnd.handleUnpinnedTabDrop}
      >
        {#each unpinnedTabs as tab (tab.id)}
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
          <span class="new-tab-plus" aria-hidden="true">+</span>
          <span class="new-tab-label">Yeni Sekme</span>
          <span class="kbd-hint" aria-hidden="true">{isMac() ? '⌘T' : 'Ctrl + T'}</span>
        </button>
      </div>
    </section>

    <!-- 4. Local Surf Notebooks (preserved without deletion/migration, collapsed by default) -->
    {#if localNotebooks.length > 0}
      <div class="local-footer">
        <button
          type="button"
          class="local-toggle"
          aria-expanded={!uiState.localNotebooksCollapsed}
          onclick={() =>
            persistUiState({
              ...uiState,
              localNotebooksCollapsed: !uiState.localNotebooksCollapsed
            })}
        >
          <svg
            class="local-folder-icon"
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
          </svg>
          <span class="local-label">Yerel Defterler</span>
          <span class="local-count">{localNotebooks.length}</span>
          <svg
            class="local-chev"
            class:open={!uiState.localNotebooksCollapsed}
            viewBox="0 0 16 16"
            width="13"
            height="13"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M6 4l4 4-4 4" />
          </svg>
        </button>

        {#if !uiState.localNotebooksCollapsed}
          <div class="local-list">
            <button
              type="button"
              class="local-item"
              onclick={(e) => handleOpenLocalNotebook('drafts', e.ctrlKey || e.metaKey)}
            >
              <span>Taslaklar</span>
            </button>
            {#each localNotebooks as nb (nb.id)}
              <button
                type="button"
                class="local-item"
                onclick={(e) => handleOpenLocalNotebook(nb.id, e.ctrlKey || e.metaKey)}
              >
                <span>{nb.nameValue}</span>
              </button>
            {/each}
          </div>
        {/if}
      </div>
    {/if}
  </div>

  <div
    class="resize-handle"
    onmousedown={handleResizeMouseDown}
    data-resizing={isResizingWidth}
  ></div>
</div>

<style lang="scss">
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
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 2px;
    border-radius: 8px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.1), rgba(239, 228, 207, 0.14));
    background: light-dark(rgba(255, 253, 248, 0.65), rgba(38, 34, 28, 0.55));
  }

  .density-btn {
    min-width: 22px;
    height: 20px;
    padding: 0 5px;
    border: 1px solid transparent;
    border-radius: 6px;
    background: transparent;
    color: light-dark(#766d60, #9d9486);
    font: inherit;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;

    &:hover {
      color: light-dark(#1b1712, #ffffff);
    }

    &.active {
      background: light-dark(#fffdf9, rgba(64, 56, 46, 0.95));
      border-color: light-dark(rgba(224, 122, 63, 0.6), rgba(240, 149, 89, 0.6));
      color: light-dark(#c2581d, #f6ad7b);
    }
  }

  .pinned-grid {
    display: grid;
    grid-template-columns: repeat(var(--pinned-cols, 5), minmax(0, 1fr));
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
      font-size: 17px;
      line-height: 1;
      color: light-dark(#5b544a, #c7bfb2);
    }

    .new-tab-label {
      flex: 1;
      text-align: left;
    }
  }

  .local-footer {
    margin-top: auto;
    padding-top: 8px;
    border-top: 1px solid light-dark(rgba(27, 23, 18, 0.1), rgba(239, 228, 207, 0.12));
    display: flex;
    flex-direction: column;
    gap: 2px;
    app-region: no-drag;
  }

  .local-toggle {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 6px;
    border: none;
    border-radius: 9px;
    background: transparent;
    color: light-dark(#3b352d, #d4ccc0);
    font: inherit;
    font-size: 13.5px;
    font-weight: 560;
    cursor: pointer;
    text-align: left;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.055), rgba(255, 255, 255, 0.065));
      color: light-dark(#1b1712, #ffffff);
    }
  }

  .local-folder-icon {
    color: light-dark(#6c6356, #a89f91);
    flex-shrink: 0;
  }

  .local-label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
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

  .local-chev {
    color: light-dark(#7c7366, #9d9486);
    flex-shrink: 0;
    transition: transform 110ms ease;

    &.open {
      transform: rotate(90deg);
    }
  }

  .local-list {
    display: flex;
    flex-direction: column;
    gap: 1px;
    margin-left: 14px;
    padding-left: 10px;
    border-left: 1px solid light-dark(rgba(27, 23, 18, 0.12), rgba(239, 228, 207, 0.14));
  }

  .local-item {
    padding: 6px 8px;
    border: none;
    border-radius: 7px;
    background: transparent;
    color: light-dark(#3b352d, #d4ccc0);
    font: inherit;
    font-size: 13px;
    text-align: left;
    cursor: pointer;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.06), rgba(255, 255, 255, 0.07));
      color: light-dark(#1b1712, #ffffff);
    }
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

  :global([data-tab-id^='tab-']) {
    view-transition-name: var(--tab-id);
  }
</style>
