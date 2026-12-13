<svelte:options runes={true} />

<script lang="ts">
  import Self from './SidebarTabFolderNode.svelte'
  import VerticalUnpinnedTab from './VerticalUnpinnedTab.svelte'
  import type { TabItem } from '@deta/services/tabs'
  import { MAX_TAB_FOLDER_DEPTH, type TabFolderTreeNode } from './sidebarFoldersState'

  let {
    node,
    activeTabId = null,
    isResizing = false,
    onToggleCollapse,
    onAssignActiveTab,
    onDropTabIntoFolder,
    onStartCreateSubfolder,
    onStartRename,
    onDeleteFolder,
    onRemoveTabFromFolder,
    inlineForm = null,
    inlineName = '',
    inlineError = '',
    onInlineNameChange,
    onSubmitInline,
    onCancelInline
  }: {
    node: TabFolderTreeNode<TabItem>
    activeTabId?: string | null
    isResizing?: boolean
    onToggleCollapse: (folderId: string) => void
    onAssignActiveTab: (folderId: string) => void
    onDropTabIntoFolder: (tabId: string, folderId: string) => void
    onStartCreateSubfolder: (parentId: string) => void
    onStartRename: (folder: TabFolderTreeNode<TabItem>['folder']) => void
    onDeleteFolder: (folderId: string) => void
    onRemoveTabFromFolder: (tabId: string) => void
    inlineForm?: { mode: 'create-sub' | 'rename'; targetId: string } | null
    inlineName?: string
    inlineError?: string
    onInlineNameChange: (value: string) => void
    onSubmitInline: (e: Event) => void
    onCancelInline: () => void
  } = $props()

  let dragOver = $state(false)

  const handleDragOver = (e: DragEvent) => {
    if (!e.dataTransfer?.types.includes('application/x-nitorel-tab-id')) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    dragOver = true
  }

  const handleDragLeave = () => {
    dragOver = false
  }

  const handleDrop = (e: DragEvent) => {
    dragOver = false
    const tabId = e.dataTransfer?.getData('application/x-nitorel-tab-id')
    if (!tabId) return
    e.preventDefault()
    e.stopPropagation()
    onDropTabIntoFolder(tabId, node.folder.id)
  }

  const isRenamingHere = $derived(
    inlineForm?.mode === 'rename' && inlineForm.targetId === node.folder.id
  )
  const isCreatingSubHere = $derived(
    inlineForm?.mode === 'create-sub' && inlineForm.targetId === node.folder.id
  )

  const colorHex = $derived.by(() => {
    switch (node.folder.color) {
      case 'teal':
        return '#4b8fa6'
      case 'violet':
        return '#846cb4'
      case 'rose':
        return '#d07d88'
      case 'ink':
        return '#4c463e'
      default:
        return '#c68a3f'
    }
  })
</script>

<div class="tab-folder-node" data-tab-folder-id={node.folder.id}>
  {#if isRenamingHere}
    <form class="tf-inline-form" style:--depth={node.depth} onsubmit={onSubmitInline}>
      <input
        type="text"
        value={inlineName}
        oninput={(e) => onInlineNameChange((e.currentTarget as HTMLInputElement).value)}
        onkeydown={(e) => {
          if (e.key === 'Escape') onCancelInline()
        }}
        placeholder="Klasör adı…"
        maxlength="60"
        aria-label="Sekme klasörünü yeniden adlandır"
      />
      <button type="submit" class="tf-ok" disabled={!inlineName.trim()}>✓</button>
      <button type="button" class="tf-no" onclick={onCancelInline}>×</button>
    </form>
    {#if inlineError}
      <p class="tf-err" style:--depth={node.depth} role="alert">{inlineError}</p>
    {/if}
  {:else}
    <div
      class="tf-row"
      class:drag-over={dragOver}
      style:--depth={node.depth}
      role="group"
      ondragover={handleDragOver}
      ondragleave={handleDragLeave}
      ondrop={handleDrop}
    >
      <button
        type="button"
        class="tf-main"
        aria-expanded={!node.folder.collapsed}
        onclick={() => onToggleCollapse(node.folder.id)}
        title={node.folder.name}
      >
        <span class="tf-chev" class:open={!node.folder.collapsed} aria-hidden="true">▸</span>
        <svg class="tf-icon" viewBox="0 0 16 16" aria-hidden="true">
          <path
            d="M1.8 3.6c0-.8.6-1.4 1.4-1.4h3l1.3 1.4h5.3c.8 0 1.4.6 1.4 1.4v6.8c0 .8-.6 1.4-1.4 1.4H3.2c-.8 0-1.4-.6-1.4-1.4V3.6z"
            fill={colorHex}
            fill-opacity="0.24"
            stroke={colorHex}
            stroke-width="1.3"
          />
        </svg>
        <span class="tf-name">{node.folder.name}</span>
        {#if node.totalTabCount > 0}
          <span class="tf-count">{node.totalTabCount}</span>
        {/if}
      </button>

      <div class="tf-actions">
        <button
          type="button"
          class="tf-act"
          data-tab-folder-assign-active={node.folder.id}
          title="Etkin sekmeyi bu klasöre ekle"
          aria-label={`Etkin sekmeyi ${node.folder.name} klasörüne ekle`}
          onclick={(e) => {
            e.stopPropagation()
            onAssignActiveTab(node.folder.id)
          }}
        >
          ↙
        </button>
        {#if node.depth + 1 < MAX_TAB_FOLDER_DEPTH}
          <button
            type="button"
            class="tf-act"
            data-tab-folder-add-sub={node.folder.id}
            title="Alt klasör oluştur"
            aria-label={`${node.folder.name} içine alt klasör oluştur`}
            onclick={(e) => {
              e.stopPropagation()
              onStartCreateSubfolder(node.folder.id)
            }}
          >
            +
          </button>
        {/if}
        <button
          type="button"
          class="tf-act"
          data-tab-folder-rename={node.folder.id}
          title="Yeniden adlandır"
          aria-label={`${node.folder.name} adını değiştir`}
          onclick={(e) => {
            e.stopPropagation()
            onStartRename(node.folder)
          }}
        >
          ✎
        </button>
        <button
          type="button"
          class="tf-act danger"
          data-tab-folder-delete={node.folder.id}
          title="Klasörü kaldır (sekmeler açık kalır)"
          aria-label={`${node.folder.name} klasörünü kaldır`}
          onclick={(e) => {
            e.stopPropagation()
            onDeleteFolder(node.folder.id)
          }}
        >
          ×
        </button>
      </div>
    </div>
  {/if}

  {#if isCreatingSubHere}
    <form class="tf-inline-form" style:--depth={node.depth + 1} onsubmit={onSubmitInline}>
      <input
        type="text"
        value={inlineName}
        oninput={(e) => onInlineNameChange((e.currentTarget as HTMLInputElement).value)}
        onkeydown={(e) => {
          if (e.key === 'Escape') onCancelInline()
        }}
        placeholder="Alt klasör adı…"
        maxlength="60"
        aria-label="Yeni alt sekme klasörü adı"
      />
      <button type="submit" class="tf-ok" disabled={!inlineName.trim()}>✓</button>
      <button type="button" class="tf-no" onclick={onCancelInline}>×</button>
    </form>
    {#if inlineError}
      <p class="tf-err" style:--depth={node.depth + 1} role="alert">{inlineError}</p>
    {/if}
  {/if}

  {#if !node.folder.collapsed}
    <div class="tf-children" style:--depth={node.depth}>
      {#each node.children as child (child.folder.id)}
        <Self
          node={child}
          {activeTabId}
          {isResizing}
          {onToggleCollapse}
          {onAssignActiveTab}
          {onDropTabIntoFolder}
          {onStartCreateSubfolder}
          {onStartRename}
          {onDeleteFolder}
          {onRemoveTabFromFolder}
          {inlineForm}
          {inlineName}
          {inlineError}
          {onInlineNameChange}
          {onSubmitInline}
          {onCancelInline}
        />
      {/each}

      {#each node.tabs as tab (tab.id)}
        <div class="tf-tab-wrap" style:--depth={node.depth + 1}>
          <div class="tf-tab-slot">
            <VerticalUnpinnedTab
              {tab}
              active={activeTabId === tab.id}
              height={34}
              showCloseButton={true}
              {isResizing}
            />
          </div>
          <button
            type="button"
            class="ungroup-btn"
            title="Klasörden çıkar"
            aria-label="Sekmeyi klasörden çıkar"
            onclick={() => onRemoveTabFromFolder(tab.id)}
          >
            ↗
          </button>
        </div>
      {/each}

      {#if node.children.length === 0 && node.tabs.length === 0 && !isCreatingSubHere}
        <p class="tf-empty" style:--depth={node.depth + 1}>Boş klasör · ↙ ile sekme ekle</p>
      {/if}
    </div>
  {/if}
</div>

<style lang="scss">
  .tab-folder-node {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .tf-row {
    display: flex;
    align-items: center;
    gap: 2px;
    padding-left: calc(var(--depth, 0) * 12px);
    border-radius: 8px;
    transition: background-color 110ms ease;

    &:hover,
    &:focus-within {
      background: light-dark(rgba(27, 23, 18, 0.06), rgba(255, 255, 255, 0.07));

      .tf-actions {
        opacity: 1;
      }
    }

    &.drag-over {
      background: light-dark(rgba(198, 138, 63, 0.18), rgba(242, 196, 141, 0.2));
      outline: 1.5px dashed light-dark(#c68a3f, #f2c48d);
      outline-offset: -1px;
    }
  }

  .tf-main {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 5px 6px;
    border: none;
    background: transparent;
    color: light-dark(#1b1712, #f4efe5);
    font: inherit;
    font-size: 12.5px;
    font-weight: 560;
    text-align: left;
    cursor: pointer;
  }

  .tf-chev {
    width: 11px;
    font-size: 10px;
    color: light-dark(#7c7366, #9d9486);
    display: inline-flex;
    justify-content: center;
    transition: transform 120ms ease;
    flex-shrink: 0;

    &.open {
      transform: rotate(90deg);
    }
  }

  .tf-icon {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
  }

  .tf-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tf-count {
    font-size: 10.5px;
    font-weight: 600;
    color: light-dark(#7c7366, #9c9283);
    padding: 0 3px;
    flex-shrink: 0;
  }

  .tf-actions {
    display: inline-flex;
    align-items: center;
    gap: 1px;
    padding-right: 4px;
    opacity: 0;
    transition: opacity 110ms ease;
  }

  .tf-act {
    width: 19px;
    height: 19px;
    border: none;
    border-radius: 5px;
    background: transparent;
    color: light-dark(#5b544a, #c7bfb2);
    font: inherit;
    font-size: 11.5px;
    line-height: 1;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.1), rgba(255, 255, 255, 0.14));
      color: light-dark(#1b1712, #ffffff);
    }

    &.danger:hover {
      color: #b43c2f;
    }
  }

  .tf-children {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .tf-tab-wrap {
    display: flex;
    align-items: center;
    gap: 2px;
    padding-left: calc(var(--depth, 1) * 10px);

    &:hover .ungroup-btn {
      opacity: 1;
    }
  }

  .tf-tab-slot {
    flex: 1;
    min-width: 0;
  }

  .ungroup-btn {
    width: 18px;
    height: 18px;
    border: none;
    border-radius: 5px;
    background: transparent;
    color: light-dark(#7b7265, #9c9283);
    font: inherit;
    font-size: 10.5px;
    cursor: pointer;
    opacity: 0;
    flex-shrink: 0;
    transition: opacity 110ms ease;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.12));
      color: light-dark(#1b1712, #ffffff);
    }
  }

  .tf-empty {
    margin: 0;
    padding: 3px 8px 4px calc(var(--depth, 1) * 12px + 12px);
    font-size: 11px;
    color: light-dark(#8b8276, #8e8579);
  }

  .tf-inline-form {
    display: flex;
    align-items: center;
    gap: 3px;
    padding: 3px 4px 3px calc(var(--depth, 0) * 12px + 6px);

    input {
      flex: 1;
      min-width: 0;
      padding: 4px 7px;
      border-radius: 6px;
      border: 1px solid light-dark(rgba(27, 23, 18, 0.35), rgba(239, 228, 207, 0.3));
      background: light-dark(#fffdf8, #24201a);
      color: light-dark(#1b1712, #f4efe5);
      font: inherit;
      font-size: 12px;
      outline: none;
    }
  }

  .tf-ok,
  .tf-no {
    width: 22px;
    height: 22px;
    border-radius: 6px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.2), rgba(239, 228, 207, 0.2));
    font: inherit;
    font-size: 12px;
    cursor: pointer;
    flex-shrink: 0;
  }

  .tf-ok {
    background: light-dark(#1b1712, #f4efe5);
    color: light-dark(#fbf6ec, #1b1712);

    &:disabled {
      opacity: 0.45;
      cursor: default;
    }
  }

  .tf-no {
    background: transparent;
    color: light-dark(#5b544a, #c7bfb2);
  }

  .tf-err {
    margin: 0;
    padding: 1px 6px 3px calc(var(--depth, 0) * 12px + 8px);
    font-size: 11px;
    font-weight: 600;
    color: light-dark(#9a4319, #efb27d);
  }
</style>
