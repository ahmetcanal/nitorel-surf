<svelte:options runes={true} />

<script lang="ts">
  import { HTMLDragZone, type DragculaDragEvent } from '@deta/dragcula'
  import { DragTypeNames, type DragTypes } from '@deta/types'
  import type { TabItem } from '@deta/services/tabs'
  import type { SurfCollectionItem } from '@deta/services/ipc'
  import { cleanupDropIndicators } from './TabsList/dnd.svelte'
  import Self from './SidebarCollectionsNode.svelte'
  import { collectSubtreeLinks, type SidebarCollectionTreeNode } from './sidebarCollectionsTree'

  let {
    node,
    expandedIds,
    activeUrl = '',
    canSaveActiveTab = false,
    onToggleExpand,
    onOpenLink,
    onOpenAllLinks,
    onRemoveLink,
    onSaveActiveTab,
    onDropTabData,
    onStartAddLink,
    onStartCreateSubfolder,
    onStartRename,
    onDeleteCollection,
    inlineForm = null,
    inlineName = '',
    inlineError = '',
    inlineBusy = false,
    onInlineNameChange,
    onSubmitInline,
    onCancelInline
  }: {
    node: SidebarCollectionTreeNode
    expandedIds: Set<string>
    activeUrl?: string
    canSaveActiveTab?: boolean
    onToggleExpand: (collectionId: string) => void
    onOpenLink: (item: SurfCollectionItem, newTab: boolean) => void
    onOpenAllLinks: (items: SurfCollectionItem[]) => void
    onRemoveLink: (itemId: string) => void
    onSaveActiveTab: (collectionId: string) => void
    onDropTabData: (
      payload: { tabId?: string; url?: string; title?: string },
      collectionId: string
    ) => void
    onStartAddLink: (collectionId: string) => void
    onStartCreateSubfolder: (parentId: string) => void
    onStartRename: (collection: SidebarCollectionTreeNode['collection']) => void
    onDeleteCollection: (collectionId: string) => void
    inlineForm?: { mode: 'create-sub' | 'rename' | 'add-link'; targetId: string } | null
    inlineName?: string
    inlineError?: string
    inlineBusy?: boolean
    onInlineNameChange: (value: string) => void
    onSubmitInline: (e: Event) => void
    onCancelInline: () => void
  } = $props()

  let nativeDragOver = $state(false)

  const acceptSurfTabDrag = (dragOperation: any) => {
    return Boolean(dragOperation?.item?.data?.hasData?.(DragTypeNames.SURF_TAB))
  }

  const handleDragculaDrop = (dragEvent: DragculaDragEvent<DragTypes>) => {
    nativeDragOver = false
    if (!dragEvent.item?.data?.hasData(DragTypeNames.SURF_TAB)) {
      return
    }
    const draggedTab = dragEvent.item.data.getData(DragTypeNames.SURF_TAB) as TabItem | undefined
    if (draggedTab) {
      onDropTabData(
        {
          tabId: draggedTab.id,
          url: draggedTab.view?.urlValue ?? '',
          title: draggedTab.view?.titleValue ?? ''
        },
        node.collection.id
      )
    }
    dragEvent.continue()
    cleanupDropIndicators()
  }

  const handleNativeDragOver = (e: DragEvent) => {
    if (
      !e.dataTransfer?.types.includes('application/x-nitorel-tab-id') &&
      !e.dataTransfer?.types.includes('text/uri-list')
    ) {
      return
    }
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    nativeDragOver = true
  }

  const handleNativeDragLeave = () => {
    nativeDragOver = false
  }

  const handleNativeDrop = (e: DragEvent) => {
    nativeDragOver = false
    const tabId = e.dataTransfer?.getData('application/x-nitorel-tab-id')
    if (tabId) {
      e.preventDefault()
      e.stopPropagation()
      onDropTabData({ tabId }, node.collection.id)
      return
    }
    const uri = e.dataTransfer?.getData('text/uri-list')?.trim()
    if (uri && !uri.startsWith('#')) {
      e.preventDefault()
      e.stopPropagation()
      onDropTabData({ url: uri.split('\n')[0]?.trim() }, node.collection.id)
    }
  }

  const isExpanded = $derived(expandedIds.has(node.collection.id))
  const isRenamingHere = $derived(
    inlineForm?.mode === 'rename' && inlineForm.targetId === node.collection.id
  )
  const isCreatingSubHere = $derived(
    inlineForm?.mode === 'create-sub' && inlineForm.targetId === node.collection.id
  )
  const isAddingLinkHere = $derived(
    inlineForm?.mode === 'add-link' && inlineForm.targetId === node.collection.id
  )

  const colorToken = $derived.by(() => {
    switch (node.collection.color) {
      case 'rose':
        return '#d07d88'
      case 'teal':
        return '#4b8fa6'
      case 'violet':
        return '#846cb4'
      case 'ink':
        return '#4c463e'
      default:
        return '#c68a3f'
    }
  })

  const stripTrailingSlashes = (value: string) => {
    let end = value.length
    while (end > 0 && value.charCodeAt(end - 1) === 47) end -= 1
    return end === value.length ? value : value.slice(0, end)
  }

  const isActiveUrl = (url: string) => {
    if (!activeUrl || !url) return false
    return stripTrailingSlashes(activeUrl) === stripTrailingSlashes(url)
  }

  const hostOf = (url: string) => {
    try {
      return new URL(url).hostname.replace(/^www\./, '')
    } catch {
      return ''
    }
  }
</script>

<div class="col-node" data-surf-collection-id={node.collection.id}>
  {#if isRenamingHere}
    <form class="inline-row-form" style:--depth={node.depth} onsubmit={onSubmitInline}>
      <input
        type="text"
        value={inlineName}
        oninput={(e) => onInlineNameChange((e.currentTarget as HTMLInputElement).value)}
        onkeydown={(e) => {
          if (e.key === 'Escape') onCancelInline()
        }}
        placeholder="Koleksiyon adı…"
        maxlength="80"
        aria-label="Koleksiyonu yeniden adlandır"
      />
      <button type="submit" class="mini-save" disabled={inlineBusy || !inlineName.trim()}>✓</button>
      <button type="button" class="mini-cancel" onclick={onCancelInline}>×</button>
    </form>
    {#if inlineError}
      <p class="inline-err" style:--depth={node.depth} role="alert">{inlineError}</p>
    {/if}
  {:else}
    <div
      class="folder-row"
      class:drag-over={nativeDragOver}
      style:--depth={node.depth}
      role="group"
      data-collection-dropzone={node.collection.id}
      use:HTMLDragZone.action={{
        id: `surf-collection-drop-${node.collection.id}`,
        accepts: acceptSurfTabDrag
      }}
      onDrop={handleDragculaDrop}
      ondragover={handleNativeDragOver}
      ondragleave={handleNativeDragLeave}
      ondrop={handleNativeDrop}
    >
      <button
        type="button"
        class="folder-main"
        aria-expanded={isExpanded}
        onclick={() => onToggleExpand(node.collection.id)}
        title={node.collection.name}
      >
        <span class="chev" class:open={isExpanded} aria-hidden="true">▸</span>
        <span class="folder-dot" style:background={colorToken} aria-hidden="true"></span>
        <span class="folder-name">{node.collection.name}</span>
        {#if node.totalCount > 0}
          <span class="folder-count">{node.totalCount}</span>
        {/if}
      </button>

      <div class="row-actions">
        {#if node.totalCount > 0}
          <button
            type="button"
            class="row-act"
            data-col-open-all={node.collection.id}
            title="Koleksiyondaki tüm bağlantıları sekme olarak aç"
            aria-label={`${node.collection.name} içindeki tüm bağlantıları aç`}
            onclick={(e) => {
              e.stopPropagation()
              onOpenAllLinks(collectSubtreeLinks(node))
            }}
          >
            ↗
          </button>
        {/if}
        {#if canSaveActiveTab}
          <button
            type="button"
            class="row-act"
            data-col-save-active={node.collection.id}
            title="Etkin sekmeyi bu koleksiyona ekle"
            aria-label={`Etkin sekmeyi ${node.collection.name} koleksiyonuna ekle`}
            onclick={(e) => {
              e.stopPropagation()
              onSaveActiveTab(node.collection.id)
            }}
          >
            ↙
          </button>
        {/if}
        <button
          type="button"
          class="row-act"
          data-col-add-link={node.collection.id}
          title="Bağlantı ekle"
          aria-label={`${node.collection.name} koleksiyonuna bağlantı ekle`}
          onclick={(e) => {
            e.stopPropagation()
            onStartAddLink(node.collection.id)
          }}
        >
          ⛓
        </button>
        {#if node.depth < 5}
          <button
            type="button"
            class="row-act"
            data-col-add-sub={node.collection.id}
            title="Alt klasör oluştur"
            aria-label={`${node.collection.name} içine alt klasör oluştur`}
            onclick={(e) => {
              e.stopPropagation()
              onStartCreateSubfolder(node.collection.id)
            }}
          >
            +
          </button>
        {/if}
        <button
          type="button"
          class="row-act"
          data-col-rename={node.collection.id}
          title="Yeniden adlandır"
          aria-label={`${node.collection.name} adını değiştir`}
          onclick={(e) => {
            e.stopPropagation()
            onStartRename(node.collection)
          }}
        >
          ✎
        </button>
        <button
          type="button"
          class="row-act danger"
          data-col-delete={node.collection.id}
          title="Koleksiyonu sil"
          aria-label={`${node.collection.name} koleksiyonunu sil`}
          onclick={(e) => {
            e.stopPropagation()
            onDeleteCollection(node.collection.id)
          }}
        >
          ×
        </button>
      </div>
    </div>
  {/if}

  {#if isCreatingSubHere}
    <form class="inline-row-form" style:--depth={node.depth + 1} onsubmit={onSubmitInline}>
      <input
        type="text"
        value={inlineName}
        oninput={(e) => onInlineNameChange((e.currentTarget as HTMLInputElement).value)}
        onkeydown={(e) => {
          if (e.key === 'Escape') onCancelInline()
        }}
        placeholder="Alt klasör adı…"
        maxlength="80"
        aria-label="Yeni alt klasör adı"
      />
      <button type="submit" class="mini-save" disabled={inlineBusy || !inlineName.trim()}>✓</button>
      <button type="button" class="mini-cancel" onclick={onCancelInline}>×</button>
    </form>
    {#if inlineError}
      <p class="inline-err" style:--depth={node.depth + 1} role="alert">{inlineError}</p>
    {/if}
  {:else if isAddingLinkHere}
    <form class="inline-row-form" style:--depth={node.depth + 1} onsubmit={onSubmitInline}>
      <input
        type="text"
        value={inlineName}
        oninput={(e) => onInlineNameChange((e.currentTarget as HTMLInputElement).value)}
        onkeydown={(e) => {
          if (e.key === 'Escape') onCancelInline()
        }}
        placeholder="x.com veya https://…"
        maxlength="1000"
        aria-label="Koleksiyona eklenecek web adresi"
      />
      <button type="submit" class="mini-save" disabled={inlineBusy || !inlineName.trim()}>✓</button>
      <button type="button" class="mini-cancel" onclick={onCancelInline}>×</button>
    </form>
    {#if inlineError}
      <p class="inline-err" style:--depth={node.depth + 1} role="alert">{inlineError}</p>
    {/if}
  {/if}

  {#if isExpanded}
    <div class="node-children">
      {#each node.children as child (child.collection.id)}
        <Self
          node={child}
          {expandedIds}
          {activeUrl}
          {canSaveActiveTab}
          {onToggleExpand}
          {onOpenLink}
          {onOpenAllLinks}
          {onRemoveLink}
          {onSaveActiveTab}
          {onDropTabData}
          {onStartAddLink}
          {onStartCreateSubfolder}
          {onStartRename}
          {onDeleteCollection}
          {inlineForm}
          {inlineName}
          {inlineError}
          {inlineBusy}
          {onInlineNameChange}
          {onSubmitInline}
          {onCancelInline}
        />
      {/each}

      {#each node.items as item (item.id)}
        <div
          class="link-row"
          class:active={isActiveUrl(item.url)}
          style:--depth={node.depth + 1}
          data-col-link-id={item.id}
        >
          <button
            type="button"
            class="link-main"
            title={`${item.title}\n${item.url}`}
            onclick={(e) => onOpenLink(item, e.ctrlKey || e.metaKey || e.shiftKey)}
            onauxclick={(e) => {
              if (e.button === 1) onOpenLink(item, true)
            }}
          >
            <span class="bm-glyph" aria-hidden="true">↗</span>
            <span class="bm-title">{item.title}</span>
            {#if hostOf(item.url)}
              <span class="bm-host">{hostOf(item.url)}</span>
            {/if}
          </button>
          <button
            type="button"
            class="link-remove"
            title="Koleksiyondan çıkar"
            aria-label={`${item.title} bağlantısını çıkar`}
            onclick={(e) => {
              e.stopPropagation()
              onRemoveLink(item.id)
            }}
          >
            ×
          </button>
        </div>
      {/each}

      {#if node.children.length === 0 && node.items.length === 0 && !isCreatingSubHere && !isAddingLinkHere}
        <button
          type="button"
          class="empty-add-btn"
          style:--depth={node.depth + 1}
          onclick={() => onStartAddLink(node.collection.id)}
        >
          Sekme sürükle veya + bağlantı ekle
        </button>
      {/if}
    </div>
  {/if}
</div>

<style lang="scss">
  .col-node {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .folder-row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 2px;
    padding-left: calc(var(--depth, 0) * 12px);
    border-radius: 8px;
    transition:
      background-color 110ms ease,
      outline-color 110ms ease;

    &:hover,
    &:focus-within {
      background: light-dark(rgba(27, 23, 18, 0.06), rgba(255, 255, 255, 0.07));

      .row-actions {
        opacity: 1;
        pointer-events: auto;
      }
    }

    &.drag-over,
    &:global([data-drag-target='true']) {
      background: light-dark(rgba(198, 138, 63, 0.24), rgba(242, 196, 141, 0.25));
      outline: 1.5px dashed light-dark(#c68a3f, #f2c48d);
      outline-offset: -1px;
    }
  }

  .folder-main {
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
    font-weight: 550;
    text-align: left;
    cursor: pointer;

    &:focus-visible {
      outline: 1.5px solid light-dark(#1b1712, #f4efe5);
      outline-offset: -1px;
      border-radius: 7px;
    }
  }

  .chev {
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

  .folder-dot {
    width: 8px;
    height: 8px;
    border-radius: 3px;
    flex-shrink: 0;
    box-shadow: inset 0 0 0 1px rgba(27, 23, 18, 0.16);
  }

  .folder-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .folder-count {
    font-size: 10.5px;
    font-weight: 600;
    color: light-dark(#7c7366, #9c9283);
    padding: 0 4px;
    flex-shrink: 0;
  }

  .row-actions {
    position: absolute;
    right: 4px;
    top: 50%;
    transform: translateY(-50%);
    display: inline-flex;
    align-items: center;
    gap: 1px;
    padding: 1px 3px;
    border-radius: 6px;
    background: light-dark(rgba(244, 237, 223, 0.96), rgba(38, 34, 28, 0.96));
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.12);
    opacity: 0;
    pointer-events: none;
    transition: opacity 110ms ease;
  }

  .row-act {
    width: 19px;
    height: 19px;
    border: none;
    border-radius: 5px;
    background: transparent;
    color: light-dark(#5b544a, #c7bfb2);
    font-size: 12px;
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
      background: rgba(180, 42, 42, 0.14);
      color: light-dark(#9f2323, #f3a1a1);
    }
  }

  .node-children {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .link-row {
    display: flex;
    align-items: center;
    gap: 2px;
    padding-left: calc(var(--depth, 1) * 12px + 4px);
    padding-right: 4px;
    border-radius: 7px;
    transition: background-color 100ms ease;

    &:hover,
    &:focus-within {
      background: light-dark(rgba(27, 23, 18, 0.055), rgba(255, 255, 255, 0.07));

      .link-remove {
        opacity: 1;
      }
    }

    &.active {
      background: light-dark(rgba(255, 255, 255, 0.9), rgba(255, 255, 255, 0.14));
      box-shadow: inset 0 0 0 1px light-dark(rgba(27, 23, 18, 0.12), rgba(255, 255, 255, 0.14));
    }
  }

  .link-main {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 4px;
    border: none;
    background: transparent;
    color: light-dark(#3b352d, #ddd6ca);
    font: inherit;
    font-size: 12px;
    text-align: left;
    cursor: pointer;

    .link-row.active & {
      color: light-dark(#1b1712, #fff);
      font-weight: 560;
    }
  }

  .link-remove {
    width: 18px;
    height: 18px;
    border: none;
    border-radius: 5px;
    background: transparent;
    color: light-dark(#7c7366, #9d9486);
    font-size: 12px;
    line-height: 1;
    cursor: pointer;
    opacity: 0;
    flex-shrink: 0;
    transition: opacity 100ms ease;

    &:hover {
      background: rgba(180, 42, 42, 0.14);
      color: light-dark(#9f2323, #f3a1a1);
    }
  }

  .bm-glyph {
    font-size: 10px;
    color: light-dark(#8a7f70, #968c7e);
    flex-shrink: 0;
  }

  .bm-title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .bm-host {
    font-size: 10px;
    color: light-dark(#8a7f70, #8f8678);
    flex-shrink: 0;
    max-width: 68px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .empty-add-btn {
    margin: 2px 6px 2px calc(var(--depth, 1) * 12px + 12px);
    padding: 3px 6px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: light-dark(#7c7366, #9d9486);
    font: inherit;
    font-size: 11px;
    text-align: left;
    cursor: pointer;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.06), rgba(255, 255, 255, 0.08));
      color: light-dark(#1b1712, #f4efe5);
    }
  }

  .inline-row-form {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 3px 4px 3px calc(var(--depth, 0) * 12px + 4px);

    input {
      flex: 1;
      min-width: 0;
      padding: 4px 7px;
      border-radius: 6px;
      border: 1px solid light-dark(rgba(27, 23, 18, 0.22), rgba(255, 255, 255, 0.22));
      background: light-dark(#fff, #1d1a16);
      color: light-dark(#1b1712, #f4efe5);
      font: inherit;
      font-size: 12px;
      outline: none;

      &:focus {
        border-color: light-dark(#1b1712, #f4efe5);
      }
    }
  }

  .mini-save,
  .mini-cancel {
    width: 22px;
    height: 22px;
    border-radius: 6px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(255, 255, 255, 0.18));
    background: light-dark(#fff, #26221c);
    color: light-dark(#1b1712, #f4efe5);
    font-size: 12px;
    cursor: pointer;
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;

    &:disabled {
      opacity: 0.45;
      cursor: default;
    }
  }

  .mini-save {
    background: light-dark(#1b1712, #f4efe5);
    color: light-dark(#faf7f0, #1b1712);
    border-color: transparent;
  }

  .inline-err {
    margin: 0 6px 2px calc(var(--depth, 0) * 12px + 8px);
    font-size: 11px;
    color: light-dark(#9f2323, #f3a1a1);
  }
</style>
