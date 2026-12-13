<script lang="ts">
  import { useTabs } from '@deta/services/tabs'
  import { useBrowser } from '@deta/services/browser'
  import { useNotebookManager } from '@deta/services/notebooks'
  import type { SurfCollectionItem } from '@deta/services/ipc'
  import VerticalPinnedTab from './VerticalPinnedTab.svelte'
  import VerticalUnpinnedTab from './VerticalUnpinnedTab.svelte'
  import SidebarCollectionsTree from './SidebarCollectionsTree.svelte'
  import { Icon } from '@deta/icons'
  import { isMac } from '@deta/utils'
  import {
    calculateVerticalTabLayout,
    measureContainerHeight,
    needsVerticalScrolling
  } from './TabsList/verticalTabsLayout.svelte'
  import type { VerticalLayoutCalculation } from './types'
  import { onMount, onDestroy, tick } from 'svelte'
  import { useDebounce } from '@deta/utils'
  import { Button } from '@deta/ui'
  import { HTMLAxisDragZone, HTMLDragZone } from '@deta/dragcula'
  import { createTabsDragAndDrop, cleanupDropIndicators } from './TabsList/dnd.svelte'
  import {
    ensureCollectionExpanded,
    loadSidebarUiState,
    saveSidebarUiState,
    toggleCollectionExpanded,
    type SidebarUiState
  } from './sidebarCollectionsTree'

  const WIDTH_STORAGE_KEY = 'nitorel-vertical-sidebar-width'

  const tabsService = useTabs()
  const browser = useBrowser()
  const notebookManager = useNotebookManager()

  let containerElement: HTMLDivElement
  let scrollContainerElement: HTMLDivElement
  let containerHeight = $state(0)
  let layoutCalculation = $state<VerticalLayoutCalculation | null>(null)
  let isResizing = $state(false)
  let needsScrolling = $state(false)

  // Persisted sidebar width
  const storedWidth = Number(localStorage.getItem(WIDTH_STORAGE_KEY) || '256')
  const initialWidth = Number.isFinite(storedWidth)
    ? Math.max(210, Math.min(400, storedWidth))
    : 256
  let isResizingWidth = $state(false)
  let targetTabsWidth = $state(initialWidth)
  let tabsWidth = $state(initialWidth)
  let raf: number | null = null

  // UI-only expand/collapse state for local collections & legacy local notebooks
  let uiState = $state<SidebarUiState>(loadSidebarUiState(globalThis.localStorage))
  let sidebarFilter = $state('')

  const dnd = createTabsDragAndDrop(tabsService)

  const persistUiState = (next: SidebarUiState) => {
    uiState = next
    saveSidebarUiState(next, globalThis.localStorage)
  }

  const expandedCollectionSet = $derived(new Set(uiState.expandedCollectionIds))
  const normalizedSidebarFilter = $derived(sidebarFilter.trim().toLocaleLowerCase('tr'))
  const matchesTabFilter = (tab: (typeof tabsService.tabs)[number]) => {
    if (!normalizedSidebarFilter) return true
    const title = (tab.view?.titleValue ?? '').toLocaleLowerCase('tr')
    const url = (tab.view?.urlValue ?? '').toLocaleLowerCase('tr')
    return title.includes(normalizedSidebarFilter) || url.includes(normalizedSidebarFilter)
  }
  const pinnedTabs = $derived(tabsService.tabs.filter((t) => t.pinned && matchesTabFilter(t)))
  const unpinnedTabs = $derived(tabsService.tabs.filter((t) => !t.pinned && matchesTabFilter(t)))
  const activeUrl = $derived(tabsService.activeTab?.view?.urlValue ?? '')
  const activeTitle = $derived(tabsService.activeTab?.view?.titleValue ?? '')
  const localNotebooks = $derived(notebookManager.sortedNotebooks ?? [])

  const handleNewTab = () => {
    tabsService.openNewTabPage()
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
    targetTabsWidth = Math.max(210, Math.min(targetTabsWidth + e.movementX, 400))
    if (raf === null) raf = requestAnimationFrame(rafCbk)
  }

  const handleResizingMouseUp = (e: MouseEvent) => {
    e.preventDefault()
    window.removeEventListener('mousemove', handleResizingMouseMove, { capture: true })
    isResizingWidth = false
    document.body.style.userSelect = ''
    document.body.style.cursor = ''
    try {
      localStorage.setItem(WIDTH_STORAGE_KEY, String(Math.round(targetTabsWidth)))
    } catch {}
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

    tick().then(() => updateHeight())
    window.addEventListener('resize', handleResize)

    const resizeObserver = new ResizeObserver(() => {
      handleResize()
    })
    if (containerElement) {
      resizeObserver.observe(containerElement)
    }

    return () => {
      window.removeEventListener('resize', handleResize)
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
    <!-- Compact live filter across local collections & open tabs -->
    <div class="sidebar-filter">
      <input
        type="search"
        bind:value={sidebarFilter}
        placeholder="Sekme veya koleksiyon ara…"
        aria-label="Sekme veya koleksiyon ara"
        spellcheck="false"
        onkeydown={(e) => {
          if (e.key === 'Escape') sidebarFilter = ''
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
      {/if}
    </div>

    <!-- 1. Local Tab Collections (independent from Marks; drop tabs here to save) -->
    <SidebarCollectionsTree
      collapsed={uiState.collectionsSectionCollapsed}
      expandedIds={expandedCollectionSet}
      {activeUrl}
      {activeTitle}
      searchFilter={sidebarFilter}
      resolveTabById={(tabId) => {
        const found = tabsService.tabs.find((t) => t.id === tabId)
        return found
          ? { url: found.view?.urlValue ?? '', title: found.view?.titleValue ?? '' }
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
    />

    <div class="sidebar-divider"></div>

    <!-- 2. Open & Pinned Tabs (isolated Dragcula reorder/pin zone so drops on collections never pin) -->
    <section class="tabs-section" aria-label="Açık sekmeler">
      <header class="tabs-section-head">
        <span class="tabs-section-label">
          SEKMELER{#if tabsService.tabs.length > 0}
            · {tabsService.tabs.length}{/if}
        </span>
      </header>

      {#if pinnedTabs.length === 0}
        <div
          class="pin-zone-hint"
          use:HTMLDragZone.action={{
            id: 'vertical-tabs-pin-zone',
            accepts: dnd.acceptUnpinnedTabDrag
          }}
          onDrop={dnd.handlePinZoneDrop}
        ></div>
      {/if}

      <div
        class="tabs-drag-zone"
        axis="vertical"
        use:HTMLAxisDragZone.action={{
          accepts: dnd.acceptTabDrag
        }}
        onDrop={dnd.handleTabDrop}
      >
        {#if pinnedTabs.length > 0}
          <div class="pinned-group">
            {#each pinnedTabs as tab (tab.id)}
              <VerticalPinnedTab
                {tab}
                active={tabsService.activeTab?.id === tab.id}
                height={36}
                {isResizing}
              />
            {/each}
          </div>
          <div class="sidebar-divider"></div>
        {/if}

        <div class="ungrouped-tabs">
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
      </div>

      <div class="add-tab-btn-container">
        <Button onclick={handleNewTab} size="md">
          <Icon name="add" size="1.05rem" />
          <span>Yeni sekme</span>
        </Button>
      </div>
    </section>

    <!-- 3. Existing local Surf notebooks preserved without deletion/migration (collapsed by default) -->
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
          <span class="local-chev" class:open={!uiState.localNotebooksCollapsed} aria-hidden="true">
            ▸
          </span>
          <span>Yerel defterler</span>
          <span class="local-count">{localNotebooks.length}</span>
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
    width: var(--tabsWidth, 256px);
    min-width: 210px;
    max-width: 400px;
    padding-top: 3rem;
    display: flex;
    flex-direction: column;
    --fold-width: 0.5rem;
    &:not(.mac) {
      padding-top: 0rem;
    }
  }

  .tabs-drag-zone {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .pinned-group {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .sidebar-filter {
    position: relative;
    display: flex;
    align-items: center;
    padding: 0 2px 4px;
    app-region: no-drag;

    input {
      width: 100%;
      box-sizing: border-box;
      padding: 5px 24px 5px 9px;
      border-radius: 8px;
      border: 1px solid light-dark(rgba(27, 23, 18, 0.14), rgba(239, 228, 207, 0.16));
      background: light-dark(rgba(255, 253, 248, 0.72), rgba(38, 34, 28, 0.6));
      color: light-dark(#1b1712, #f4efe5);
      font: inherit;
      font-size: 11.5px;
      outline: none;

      &::placeholder {
        color: light-dark(#887f72, #8e8579);
      }

      &:focus {
        border-color: light-dark(rgba(27, 23, 18, 0.45), rgba(239, 228, 207, 0.4));
        background: light-dark(#fffdf8, #24201a);
      }
    }
  }

  .filter-clear {
    position: absolute;
    right: 6px;
    border: none;
    background: transparent;
    color: light-dark(#766d60, #9b9182);
    font: inherit;
    font-size: 13px;
    cursor: pointer;
    padding: 0 3px;
  }

  .sidebar-divider {
    height: 1px;
    background: light-dark(rgba(27, 23, 18, 0.11), rgba(239, 228, 207, 0.12));
    margin: 4px 6px;
    flex-shrink: 0;
  }

  .tabs-section {
    display: flex;
    flex-direction: column;
    gap: 4px;
    app-region: no-drag;
  }

  .tabs-section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 2px 6px;
  }

  .tabs-section-label {
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.08em;
    color: light-dark(#6d6253, #a69c8e);
  }

  .ungrouped-tabs {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .local-footer {
    margin-top: auto;
    padding-top: 8px;
    border-top: 1px solid light-dark(rgba(27, 23, 18, 0.08), rgba(239, 228, 207, 0.1));
    display: flex;
    flex-direction: column;
    gap: 2px;
    app-region: no-drag;
  }

  .local-toggle {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 5px 6px;
    border: none;
    border-radius: 7px;
    background: transparent;
    color: light-dark(#766d60, #9b9182);
    font: inherit;
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
    text-align: left;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.05), rgba(255, 255, 255, 0.06));
      color: light-dark(#1b1712, #f4efe5);
    }
  }

  .local-chev {
    font-size: 9px;
    transition: transform 110ms ease;

    &.open {
      transform: rotate(90deg);
    }
  }

  .local-count {
    margin-left: auto;
    font-size: 10.5px;
    opacity: 0.8;
  }

  .local-list {
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding-left: 10px;
  }

  .local-item {
    padding: 4px 8px;
    border: none;
    border-radius: 7px;
    background: transparent;
    color: light-dark(#524b42, #c7bfb2);
    font: inherit;
    font-size: 12px;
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

  .pin-zone-hint {
    height: 0;
    margin: 0 0.5rem 0.25rem 0.5rem;
    border-radius: 6px;
    opacity: 0;
    transition: all 150ms ease-out;
    position: relative;
  }

  :global(body[data-dragging='true']) .pin-zone-hint {
    height: 32px;
    opacity: 1;
    background: light-dark(rgba(198, 138, 63, 0.12), rgba(242, 196, 141, 0.15));
    border: 1px dashed light-dark(rgba(198, 138, 63, 0.45), rgba(242, 196, 141, 0.45));
  }

  :global(body[data-dragging='true']) .pin-zone-hint::before {
    content: 'Sabitlemek için buraya bırak';
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    font-size: 11px;
    color: light-dark(var(--on-surface-muted), var(--on-surface-muted-dark));
    pointer-events: none;
  }

  .pin-zone-hint:global([data-drag-target='true']) {
    background: light-dark(rgba(198, 138, 63, 0.22), rgba(242, 196, 141, 0.25)) !important;
    border-color: light-dark(#c68a3f, #f2c48d) !important;
    border-style: solid !important;
  }

  .tabs-scroll-container {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    padding: 0.5rem;
    overflow-y: auto;
    overflow-x: hidden;

    &::-webkit-scrollbar {
      width: 6px;
    }

    &::-webkit-scrollbar-track {
      background: transparent;
    }

    &::-webkit-scrollbar-thumb {
      background: light-dark(var(--border-color), var(--border-color-dark));
      border-radius: 3px;

      &:hover {
        background: light-dark(var(--on-surface-muted), var(--on-surface-muted-dark));
      }
    }
  }

  .add-tab-btn-container {
    flex-shrink: 0;
    padding: 0.2rem 0 0.4rem;
    app-region: no-drag;
    display: flex;
    justify-content: flex-start;

    :global(button) {
      width: 100%;
      justify-content: flex-start;
      gap: 0.4rem;
      opacity: 0.85;
      background: light-dark(rgba(255, 253, 248, 0.65), rgba(45, 41, 35, 0.45));
      color: light-dark(var(--on-surface), var(--on-surface-dark));
      border: 1px solid light-dark(rgba(27, 23, 18, 0.12), rgba(239, 228, 207, 0.14));

      &:hover {
        background: light-dark(rgba(255, 253, 248, 0.92), rgba(45, 41, 35, 0.68));
        border-color: light-dark(rgba(27, 23, 18, 0.28), rgba(239, 228, 207, 0.3));
      }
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
