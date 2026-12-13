<script lang="ts">
  import { useTabs } from '@deta/services/tabs'
  import { useBrowser } from '@deta/services/browser'
  import { useNotebookManager } from '@deta/services/notebooks'
  import VerticalPinnedTab from './VerticalPinnedTab.svelte'
  import VerticalUnpinnedTab from './VerticalUnpinnedTab.svelte'
  import SidebarMarksTree from './SidebarMarksTree.svelte'
  import SidebarTabFolderNode from './SidebarTabFolderNode.svelte'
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
  import { HTMLAxisDragZone } from '@deta/dragcula'
  import { createTabsDragAndDrop, cleanupDropIndicators } from './TabsList/dnd.svelte'
  import {
    assignTabToFolder,
    buildTabFolderTree,
    createTabFolder,
    deleteTabFolder,
    ensureMarksFolderExpanded,
    loadSidebarFoldersState,
    pruneClosedTabs,
    renameTabFolder,
    saveSidebarFoldersState,
    toggleMarksFolderExpanded,
    toggleTabFolderCollapsed,
    type MarksSidebarBookmark,
    type SidebarFoldersState,
    type TabFolderColor
  } from './sidebarFoldersState'

  const WIDTH_STORAGE_KEY = 'nitorel-vertical-sidebar-width'
  const TAB_FOLDER_COLORS: { id: TabFolderColor; hex: string; label: string }[] = [
    { id: 'amber', hex: '#c68a3f', label: 'Kehribar' },
    { id: 'teal', hex: '#4b8fa6', label: 'Turkuaz' },
    { id: 'violet', hex: '#846cb4', label: 'Mor' },
    { id: 'rose', hex: '#d07d88', label: 'Gül' },
    { id: 'ink', hex: '#4c463e', label: 'Mürekkep' }
  ]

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

  // Arc / Ardia-style unified sidebar state (Marks tree expansion + tab folders)
  let sidebarState = $state<SidebarFoldersState>(loadSidebarFoldersState(globalThis.localStorage))
  let sidebarFilter = $state('')

  let creatingTabFolder = $state(false)
  let newTabFolderName = $state('')
  let newTabFolderColor = $state<TabFolderColor>('amber')
  let tabFolderError = $state('')

  let tfInlineForm = $state<{ mode: 'create-sub' | 'rename'; targetId: string } | null>(null)
  let tfInlineName = $state('')
  let tfInlineError = $state('')

  const dnd = createTabsDragAndDrop(tabsService)

  const persistSidebarState = (next: SidebarFoldersState) => {
    sidebarState = next
    saveSidebarFoldersState(next, globalThis.localStorage)
  }

  const expandedMarksSet = $derived(new Set(sidebarState.expandedMarksIds))
  const normalizedSidebarFilter = $derived(sidebarFilter.trim().toLocaleLowerCase('tr'))
  const matchesTabFilter = (tab: (typeof tabsService.tabs)[number]) => {
    if (!normalizedSidebarFilter) return true
    const title = (tab.view?.titleValue ?? '').toLocaleLowerCase('tr')
    const url = (tab.view?.urlValue ?? '').toLocaleLowerCase('tr')
    return title.includes(normalizedSidebarFilter) || url.includes(normalizedSidebarFilter)
  }
  const pinnedTabs = $derived(tabsService.tabs.filter((t) => t.pinned && matchesTabFilter(t)))
  const unpinnedTabs = $derived(tabsService.tabs.filter((t) => !t.pinned && matchesTabFilter(t)))
  const tabTree = $derived(
    buildTabFolderTree(sidebarState.folders, unpinnedTabs, sidebarState.tabAssignments)
  )
  const activeUrl = $derived(tabsService.activeTab?.view?.urlValue ?? '')
  const activeTitle = $derived(tabsService.activeTab?.view?.titleValue ?? '')
  const localNotebooks = $derived(notebookManager.sortedNotebooks ?? [])

  // Prune assignments for tabs that have been closed.
  $effect(() => {
    const openIds = new Set(tabsService.tabs.map((t) => t.id))
    const pruned = pruneClosedTabs(sidebarState, openIds)
    if (pruned !== sidebarState) {
      persistSidebarState(pruned)
    }
  })

  const handleNewTab = () => {
    tabsService.openNewTabPage()
  }

  const stripTrailingSlashes = (value: string) => {
    let end = value.length
    while (end > 0 && value.charCodeAt(end - 1) === 47) end -= 1
    return end === value.length ? value : value.slice(0, end)
  }

  const handleOpenMarksBookmark = (bm: MarksSidebarBookmark, newTab: boolean) => {
    if (!bm.url) return
    if (!newTab) {
      const normalized = stripTrailingSlashes(bm.url)
      const existingTab = tabsService.tabs.find(
        (t) => stripTrailingSlashes(t.view?.urlValue ?? '') === normalized
      )
      if (existingTab) {
        tabsService.setActiveTab(existingTab.id)
        return
      }
    }
    void browser.navigateToUrl(bm.url, { target: newTab ? 'tab' : 'active_tab' })
  }

  const handleOpenLocalNotebook = (notebookId: string, newTab: boolean) => {
    const url =
      notebookId === 'drafts' ? 'surf://surf/notebook/drafts' : `surf://surf/notebook/${notebookId}`
    void browser.navigateToUrl(url, { target: newTab ? 'tab' : 'active_tab' })
  }

  const startCreateRootTabFolder = () => {
    tfInlineForm = null
    tfInlineError = ''
    creatingTabFolder = true
    newTabFolderName = ''
    tabFolderError = ''
  }

  const submitCreateRootTabFolder = (e: Event) => {
    e.preventDefault()
    const res = createTabFolder(sidebarState, {
      name: newTabFolderName,
      parentId: null,
      color: newTabFolderColor
    })
    if (!res.ok) {
      tabFolderError =
        res.reason === 'duplicate_name' ? 'Bu adda bir klasör zaten var.' : 'Geçerli bir ad gir.'
      return
    }
    persistSidebarState(res.state)
    creatingTabFolder = false
    newTabFolderName = ''
    tabFolderError = ''
  }

  const handleAssignActiveTab = (folderId: string) => {
    const active = tabsService.activeTab
    if (!active || active.pinned) return
    persistSidebarState(assignTabToFolder(sidebarState, active.id, folderId))
  }

  const handleStartTfSubfolder = (parentId: string) => {
    creatingTabFolder = false
    tabFolderError = ''
    tfInlineForm = { mode: 'create-sub', targetId: parentId }
    tfInlineName = ''
    tfInlineError = ''
  }

  const handleStartTfRename = (folder: { id: string; name: string }) => {
    creatingTabFolder = false
    tabFolderError = ''
    tfInlineForm = { mode: 'rename', targetId: folder.id }
    tfInlineName = folder.name
    tfInlineError = ''
  }

  const handleSubmitTfInline = (e: Event) => {
    e.preventDefault()
    if (!tfInlineForm) return
    if (tfInlineForm.mode === 'create-sub') {
      const parent = sidebarState.folders.find((f) => f.id === tfInlineForm!.targetId)
      const res = createTabFolder(sidebarState, {
        name: tfInlineName,
        parentId: tfInlineForm.targetId,
        color: parent?.color ?? 'amber'
      })
      if (!res.ok) {
        tfInlineError =
          res.reason === 'duplicate_name'
            ? 'Bu klasörde aynı ad zaten var.'
            : res.reason === 'max_depth'
              ? 'En fazla 4 seviye alt klasör açılabilir.'
              : 'Geçerli bir ad gir.'
        return
      }
      persistSidebarState(res.state)
      tfInlineForm = null
      tfInlineName = ''
      tfInlineError = ''
    } else {
      const res = renameTabFolder(sidebarState, tfInlineForm.targetId, tfInlineName)
      if (!res.ok) {
        tfInlineError =
          res.reason === 'duplicate_name' ? 'Aynı seviyede bu ad zaten var.' : 'Geçerli bir ad gir.'
        return
      }
      persistSidebarState(res.state)
      tfInlineForm = null
      tfInlineName = ''
      tfInlineError = ''
    }
  }

  const handleCancelTfInline = () => {
    tfInlineForm = null
    tfInlineName = ''
    tfInlineError = ''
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
    axis="vertical"
    use:HTMLAxisDragZone.action={{
      accepts: dnd.acceptTabDrag
    }}
    onDrop={dnd.handleTabDrop}
  >
    <!-- Compact live filter across Marks collections & open tabs -->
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

    <!-- Pin zone indicator when no pinned tabs exist -->
    {#if pinnedTabs.length === 0}
      <div
        class="pin-zone-hint"
        use:HTMLAxisDragZone.action={{
          accepts: dnd.acceptUnpinnedTabDrag
        }}
        onDrop={dnd.handlePinZoneDrop}
      ></div>
    {:else}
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

    <!-- 1. Marks Collections Tree (folders & subfolders synced with Marks) -->
    <SidebarMarksTree
      collapsed={sidebarState.marksSectionCollapsed}
      expandedIds={expandedMarksSet}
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
        persistSidebarState({
          ...sidebarState,
          marksSectionCollapsed: !sidebarState.marksSectionCollapsed
        })}
      onToggleExpand={(id) => persistSidebarState(toggleMarksFolderExpanded(sidebarState, id))}
      onEnsureExpanded={(id) => persistSidebarState(ensureMarksFolderExpanded(sidebarState, id))}
      onOpenBookmark={handleOpenMarksBookmark}
    />

    <div class="sidebar-divider"></div>

    <!-- 2. Tab Management (Arc/Ardia-style folders, subfolders & open tabs) -->
    <section class="tabs-section" aria-label="Sekme yönetimi">
      <header class="tabs-section-head">
        <span class="tabs-section-label">
          SEKMELER{#if tabsService.tabs.length > 0}
            · {tabsService.tabs.length}{/if}
        </span>
        <button
          type="button"
          class="new-folder-btn"
          data-sidebar-new-tab-folder
          title="Yeni sekme klasörü oluştur"
          onclick={startCreateRootTabFolder}
        >
          + Klasör
        </button>
      </header>

      {#if creatingTabFolder}
        <form class="tf-create-card" onsubmit={submitCreateRootTabFolder}>
          <div class="tf-create-row">
            <input
              type="text"
              bind:value={newTabFolderName}
              placeholder="Sekme klasörü adı…"
              maxlength="60"
              aria-label="Yeni sekme klasörü adı"
              onkeydown={(e) => {
                if (e.key === 'Escape') {
                  creatingTabFolder = false
                  tabFolderError = ''
                }
              }}
            />
            <button type="submit" class="tf-mini-ok" disabled={!newTabFolderName.trim()}>✓</button>
            <button
              type="button"
              class="tf-mini-no"
              onclick={() => {
                creatingTabFolder = false
                tabFolderError = ''
              }}
            >
              ×
            </button>
          </div>
          <div class="tf-color-row" role="radiogroup" aria-label="Klasör rengi">
            {#each TAB_FOLDER_COLORS as c (c.id)}
              <button
                type="button"
                class="tf-swatch"
                class:picked={newTabFolderColor === c.id}
                style:background={c.hex}
                title={c.label}
                aria-label={c.label}
                onclick={() => (newTabFolderColor = c.id)}
              ></button>
            {/each}
          </div>
          {#if tabFolderError}
            <p class="tf-create-err" role="alert">{tabFolderError}</p>
          {/if}
        </form>
      {/if}

      {#if tabTree.roots.length > 0}
        <div class="tab-folders-list">
          {#each tabTree.roots as node (node.folder.id)}
            <SidebarTabFolderNode
              {node}
              activeTabId={tabsService.activeTab?.id ?? null}
              {isResizing}
              onToggleCollapse={(id) =>
                persistSidebarState(toggleTabFolderCollapsed(sidebarState, id))}
              onAssignActiveTab={handleAssignActiveTab}
              onDropTabIntoFolder={(tabId, folderId) =>
                persistSidebarState(assignTabToFolder(sidebarState, tabId, folderId))}
              onStartCreateSubfolder={handleStartTfSubfolder}
              onStartRename={handleStartTfRename}
              onDeleteFolder={(id) => persistSidebarState(deleteTabFolder(sidebarState, id))}
              onRemoveTabFromFolder={(tabId) =>
                persistSidebarState(assignTabToFolder(sidebarState, tabId, null))}
              inlineForm={tfInlineForm}
              inlineName={tfInlineName}
              inlineError={tfInlineError}
              onInlineNameChange={(v) => (tfInlineName = v)}
              onSubmitInline={handleSubmitTfInline}
              onCancelInline={handleCancelTfInline}
            />
          {/each}
        </div>
      {/if}

      <div class="ungrouped-tabs">
        {#each tabTree.ungroupedTabs as tab (tab.id)}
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
          aria-expanded={!sidebarState.localNotebooksCollapsed}
          onclick={() =>
            persistSidebarState({
              ...sidebarState,
              localNotebooksCollapsed: !sidebarState.localNotebooksCollapsed
            })}
        >
          <span
            class="local-chev"
            class:open={!sidebarState.localNotebooksCollapsed}
            aria-hidden="true"
          >
            ▸
          </span>
          <span>Yerel defterler</span>
          <span class="local-count">{localNotebooks.length}</span>
        </button>

        {#if !sidebarState.localNotebooksCollapsed}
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

  .new-folder-btn {
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(239, 228, 207, 0.18));
    background: light-dark(rgba(255, 253, 248, 0.72), rgba(45, 41, 35, 0.6));
    color: light-dark(#433d35, #ded6c8);
    border-radius: 6px;
    padding: 2px 7px;
    font: inherit;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;

    &:hover {
      border-color: light-dark(#1b1712, #f4efe5);
      color: light-dark(#1b1712, #ffffff);
    }
  }

  .tf-create-card {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 6px;
    border-radius: 9px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(239, 228, 207, 0.18));
    background: light-dark(rgba(255, 253, 248, 0.85), rgba(38, 34, 28, 0.85));
  }

  .tf-create-row {
    display: flex;
    align-items: center;
    gap: 4px;

    input {
      flex: 1;
      min-width: 0;
      padding: 4px 7px;
      border-radius: 6px;
      border: 1px solid light-dark(rgba(27, 23, 18, 0.25), rgba(239, 228, 207, 0.24));
      background: light-dark(#ffffff, #1e1a15);
      color: light-dark(#1b1712, #f4efe5);
      font: inherit;
      font-size: 12px;
      outline: none;
    }
  }

  .tf-mini-ok,
  .tf-mini-no {
    width: 22px;
    height: 22px;
    border-radius: 6px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.22), rgba(239, 228, 207, 0.22));
    font: inherit;
    font-size: 12px;
    cursor: pointer;
    flex-shrink: 0;
  }

  .tf-mini-ok {
    background: light-dark(#1b1712, #f4efe5);
    color: light-dark(#fbf6ec, #1b1712);

    &:disabled {
      opacity: 0.45;
      cursor: default;
    }
  }

  .tf-mini-no {
    background: transparent;
    color: light-dark(#5b544a, #c7bfb2);
  }

  .tf-color-row {
    display: flex;
    align-items: center;
    gap: 6px;
    padding-left: 2px;
  }

  .tf-swatch {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    border: 1.5px solid transparent;
    cursor: pointer;
    padding: 0;

    &.picked {
      border-color: light-dark(#1b1712, #ffffff);
      transform: scale(1.1);
    }
  }

  .tf-create-err {
    margin: 0;
    font-size: 11px;
    font-weight: 600;
    color: light-dark(#9a4319, #efb27d);
  }

  .tab-folders-list,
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
    height: 36px;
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

  .pin-zone-hint[data-drag-target='true'] {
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
