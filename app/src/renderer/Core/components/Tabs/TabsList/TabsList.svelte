<script lang="ts">
  import { useTabs } from '@deta/services/tabs'
  import TabItem from '../TabItem.svelte'
  import {
    calculateTabLayout,
    measureContainerWidth,
    type LayoutCalculation
  } from './tabsLayout.svelte'
  import { onMount, tick } from 'svelte'

  import { useDebounce } from '@deta/utils'
  import { HTMLAxisDragZone } from '@deta/dragcula'
  import { createTabsDragAndDrop } from './dnd.svelte'
  import { workspacesStore, isTabInActiveWorkspace } from '../../../stores/workspaces'
  import { tabArchiveStore } from '../../../stores/tabArchive'
  import { fromStore } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

  const tabsService = useTabs()
  const archivedState = fromStore(tabArchiveStore)

  // Workspaces: pinned tabs are shared, unpinned tabs show only in their workspace
  // and exclude archived tabs (unless active), matching VerticalTabsList.
  const visibleTabs = $derived(
    tabsService.tabs.filter(
      (tab) =>
        isTabInActiveWorkspace($workspacesStore, tab.id, tab.pinned) &&
        (tab.pinned ||
          !archivedState.current.ids.includes(tab.id) ||
          tab.id === tabsService.activeTab?.id)
    )
  )

  let containerElement: HTMLDivElement
  let containerWidth = $state(0)
  let layoutCalculation = $state<LayoutCalculation | null>(null)
  let isResizing = $state(false)

  const dnd = createTabsDragAndDrop(tabsService, (tab) =>
    isTabInActiveWorkspace($workspacesStore, tab.id, tab.pinned)
  )

  const handleNewTab = () => {
    tabsService.openNewTabPage()
  }

  // Reactive calculation of layout
  $effect(() => {
    if (containerWidth > 0 && visibleTabs.length > 0) {
      layoutCalculation = calculateTabLayout(
        visibleTabs,
        containerWidth,
        tabsService.activeTabIdValue
      )
    }
  })

  // Setup container width tracking
  onMount(() => {
    const updateWidth = () => {
      if (!containerElement) return

      containerWidth = measureContainerWidth(containerElement)
    }

    const debouncedUpdateWidth = useDebounce(updateWidth, 16)

    const handleResize = () => {
      isResizing = true
      updateWidth() // Immediate update
      debouncedUpdateWidth().then(() => {
        isResizing = false
      })
    }

    // Initial measurement
    tick().then(() => updateWidth())

    // Listen to window resize and container box changes (e.g. toggling layout)
    window.addEventListener('resize', handleResize)
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' && containerElement
        ? new ResizeObserver(() => updateWidth())
        : null
    if (resizeObserver && containerElement) {
      resizeObserver.observe(containerElement)
    }

    handleResize()

    return () => {
      window.removeEventListener('resize', handleResize)
      resizeObserver?.disconnect()
    }
  })
</script>

<div
  class="tabs-list"
  bind:this={containerElement}
  axis="horizontal"
  dragdeadzone="5"
  use:HTMLAxisDragZone.action={{
    accepts: dnd.acceptTabDrag
  }}
  onDrop={dnd.handleTabDrop}
>
  <!-- Pin zone hint when no pinned tabs exist -->
  {#if tabsService.tabs.filter((tab) => tab.pinned).length === 0}
    <div
      class="pin-zone-hint"
      use:HTMLAxisDragZone.action={{
        accepts: dnd.acceptUnpinnedTabDrag
      }}
      onDrop={dnd.handlePinZoneDrop}
    ></div>
  {/if}

  {#each visibleTabs as tab, index (tab.id)}
    <TabItem
      {tab}
      active={tabsService.activeTab?.id === tab.id}
      width={layoutCalculation?.tabDimensions[index]?.width}
      collapsed={layoutCalculation?.tabDimensions[index]?.collapsed ?? false}
      squished={layoutCalculation?.tabDimensions[index]?.squished ?? false}
      showCloseButton={layoutCalculation?.tabDimensions[index]?.showCloseButton ?? true}
      {isResizing}
    />
  {/each}

  <div class="add-tab-btn-container">
    <button
      type="button"
      class="horizontal-add-tab-btn"
      data-horizontal-add-tab
      aria-label={L('Yeni sekme aç', 'Open new tab')}
      title={L('Yeni sekme (Ctrl+T)', 'New tab (Ctrl+T)')}
      onclick={handleNewTab}
    >
      <svg
        width="15"
        height="15"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <path d="M8 3.25v9.5M3.25 8h9.5" />
      </svg>
    </button>
  </div>
</div>

<style lang="scss">
  .tabs-list {
    position: relative;
    flex-grow: 1;
    min-width: 0;
    width: 100%;
    width: -webkit-fill-available;
    flex-shrink: 1;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
    display: flex;
    align-items: center;
    gap: 0.375rem;
    padding: 4px 2px;

    &::-webkit-scrollbar {
      display: none;
    }
  }

  .add-tab-btn-container {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    app-region: no-drag;
  }

  .horizontal-add-tab-btn {
    width: 30px;
    height: 30px;
    padding: 0;
    border-radius: 9px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.14), rgba(239, 228, 207, 0.16));
    background: light-dark(rgba(255, 253, 248, 0.72), rgba(45, 41, 35, 0.52));
    color: light-dark(#3b342b, #e7dfd3);
    cursor: pointer;
    transition:
      background-color 110ms ease,
      border-color 110ms ease,
      color 110ms ease,
      transform 90ms ease;

    &:hover {
      background: light-dark(#fffdf9, rgba(64, 58, 49, 0.85));
      border-color: light-dark(rgba(27, 23, 18, 0.28), rgba(239, 228, 207, 0.3));
      color: light-dark(#1b1712, #ffffff);
    }

    &:active {
      transform: scale(0.95);
    }

    &:focus-visible {
      outline: 2px solid var(--accent, #c9853e);
      outline-offset: 1px;
    }
  }

  /* View Transitions for smooth tab reordering */
  :global([data-tab-id]) {
    view-transition-name: var(--tab-id);
  }

  /* Pin zone hint for empty state */
  .pin-zone-hint {
    width: 0;
    height: 100%;
    margin: 0 3px 0 0;
    border-radius: 6px;
    opacity: 0;
    transition: all 150ms ease-out;
    position: relative;
    flex-shrink: 0;
  }

  :global(body[data-dragging='true']) .pin-zone-hint {
    width: 100px;
    opacity: 1;
    height: -webkit-fill-available;
    background: light-dark(
      rgba(var(--accent-color-rgb, 0, 122, 204), 0.1),
      rgba(var(--accent-color-rgb, 129, 146, 255), 0.15)
    );
    border: 1px dashed
      light-dark(
        rgba(var(--accent-color-rgb, 0, 122, 204), 0.3),
        rgba(var(--accent-color-rgb, 129, 146, 255), 0.4)
      );
  }

  :global(body[data-dragging='true']) .pin-zone-hint::before {
    content: 'Pin';
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    font-size: 10px;
    color: light-dark(var(--on-surface-muted), var(--on-surface-muted-dark));
    pointer-events: none;
    white-space: nowrap;
  }

  /* Enhanced visual feedback when hovering over pin zone */
  .pin-zone-hint[data-drag-target='true'] {
    background: light-dark(
      rgba(var(--accent-color-rgb, 0, 122, 204), 0.2),
      rgba(var(--accent-color-rgb, 129, 146, 255), 0.25)
    ) !important;
    border-color: light-dark(
      rgba(var(--accent-color-rgb, 0, 122, 204), 0.5),
      rgba(var(--accent-color-rgb, 129, 146, 255), 0.6)
    ) !important;
    border-style: solid !important;
  }

  .pin-zone-hint[data-drag-target='true']::before {
    color: light-dark(var(--on-surface), var(--on-surface-dark)) !important;
    font-weight: 600;
  }

  /* Smooth transitions during reordering */
  :global(::view-transition-old(tab)),
  :global(::view-transition-new(tab)) {
    animation-duration: 200ms;
    animation-timing-function: cubic-bezier(0.165, 0.84, 0.44, 1);
  }

  /* Crossfade animation for tab reordering */
  :global(::view-transition-old(tab)) {
    animation-name: slide-out;
  }

  :global(::view-transition-new(tab)) {
    animation-name: slide-in;
  }

  @keyframes slide-out {
    to {
      transform: scale(0.95);
      opacity: 0.8;
    }
  }

  @keyframes slide-in {
    from {
      transform: scale(0.95);
      opacity: 0.8;
    }
  }
</style>
