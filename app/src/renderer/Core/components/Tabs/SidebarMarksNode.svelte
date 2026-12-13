<svelte:options runes={true} />

<script lang="ts">
  import Self from './SidebarMarksNode.svelte'
  import type { MarksSidebarBookmark, MarksSidebarTreeNode } from './sidebarFoldersState'

  let {
    node,
    expandedIds,
    activeUrl = '',
    canSaveActiveTab = false,
    onToggleExpand,
    onOpenBookmark,
    onSaveActiveTabToCollection,
    onDropTabToCollection,
    onStartAddLink,
    onStartCreateSubfolder,
    onStartRename,
    inlineForm = null,
    inlineName = '',
    inlineError = '',
    inlineBusy = false,
    onInlineNameChange,
    onSubmitInline,
    onCancelInline
  }: {
    node: MarksSidebarTreeNode
    expandedIds: Set<string>
    activeUrl?: string
    canSaveActiveTab?: boolean
    onToggleExpand: (collectionId: string) => void
    onOpenBookmark: (bookmark: MarksSidebarBookmark, newTab: boolean) => void
    onSaveActiveTabToCollection: (collectionId: string) => void
    onDropTabToCollection: (tabId: string, collectionId: string) => void
    onStartAddLink: (collectionId: string) => void
    onStartCreateSubfolder: (parentId: string) => void
    onStartRename: (collection: MarksSidebarTreeNode['collection']) => void
    inlineForm?: { mode: 'create-sub' | 'rename' | 'add-link'; targetId: string } | null
    inlineName?: string
    inlineError?: string
    inlineBusy?: boolean
    onInlineNameChange: (value: string) => void
    onSubmitInline: (e: Event) => void
    onCancelInline: () => void
  } = $props()

  let dragOver = $state(false)

  const handleDragOver = (e: DragEvent) => {
    if (!e.dataTransfer?.types.includes('application/x-nitorel-tab-id')) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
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
    onDropTabToCollection(tabId, node.collection.id)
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
    const raw = (node.collection.color ?? '').toLowerCase()
    if (raw === 'rose' || raw.includes('pink') || raw.startsWith('#e8b')) return '#d07d88'
    if (raw === 'teal' || raw.includes('blue') || raw.startsWith('#8f')) return '#4b8fa6'
    if (raw === 'violet' || raw.includes('purple')) return '#846cb4'
    return '#c68a3f'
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

<div class="marks-node" data-marks-collection-id={node.collection.id}>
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
      class:drag-over={dragOver}
      style:--depth={node.depth}
      role="group"
      ondragover={handleDragOver}
      ondragleave={handleDragLeave}
      ondrop={handleDrop}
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
        {#if canSaveActiveTab}
          <button
            type="button"
            class="row-act"
            data-marks-save-active={node.collection.id}
            title="Etkin sekmeyi bu koleksiyona kaydet"
            aria-label={`Etkin sekmeyi ${node.collection.name} koleksiyonuna kaydet`}
            onclick={(e) => {
              e.stopPropagation()
              onSaveActiveTabToCollection(node.collection.id)
            }}
          >
            ↙
          </button>
        {/if}
        <button
          type="button"
          class="row-act"
          data-marks-add-link={node.collection.id}
          title="Bu koleksiyona bağlantı kaydet"
          aria-label={`${node.collection.name} koleksiyonuna bağlantı kaydet`}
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
            data-marks-add-sub={node.collection.id}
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
          data-marks-rename={node.collection.id}
          title="Yeniden adlandır"
          aria-label={`${node.collection.name} adını değiştir`}
          onclick={(e) => {
            e.stopPropagation()
            onStartRename(node.collection)
          }}
        >
          ✎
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
        placeholder="https://… bağlantı yapıştır"
        maxlength="1000"
        aria-label="Koleksiyona kaydedilecek bağlantı"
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
          {onOpenBookmark}
          {onSaveActiveTabToCollection}
          {onDropTabToCollection}
          {onStartAddLink}
          {onStartCreateSubfolder}
          {onStartRename}
          {inlineForm}
          {inlineName}
          {inlineError}
          {inlineBusy}
          {onInlineNameChange}
          {onSubmitInline}
          {onCancelInline}
        />
      {/each}

      {#each node.bookmarks as bm (bm.id)}
        <button
          type="button"
          class="bookmark-row"
          class:active={isActiveUrl(bm.url)}
          style:--depth={node.depth + 1}
          title={`${bm.title}\n${bm.url}`}
          onclick={(e) => onOpenBookmark(bm, e.ctrlKey || e.metaKey || e.shiftKey)}
          onauxclick={(e) => {
            if (e.button === 1) onOpenBookmark(bm, true)
          }}
        >
          <span class="bm-glyph" aria-hidden="true">↗</span>
          <span class="bm-title">{bm.title}</span>
          {#if hostOf(bm.url)}
            <span class="bm-host">{hostOf(bm.url)}</span>
          {/if}
        </button>
      {/each}

      {#if node.children.length === 0 && node.bookmarks.length === 0 && !isCreatingSubHere && !isAddingLinkHere}
        <button
          type="button"
          class="empty-add-btn"
          style:--depth={node.depth + 1}
          onclick={() => onStartAddLink(node.collection.id)}
        >
          + Bağlantı ekle
        </button>
      {/if}
    </div>
  {/if}
</div>

<style lang="scss">
  .marks-node {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .folder-row {
    display: flex;
    align-items: center;
    gap: 2px;
    padding-left: calc(var(--depth, 0) * 12px);
    border-radius: 8px;
    transition: background-color 110ms ease;

    &:hover,
    &:focus-within {
      background: light-dark(rgba(27, 23, 18, 0.06), rgba(255, 255, 255, 0.07));

      .row-actions {
        opacity: 1;
      }
    }

    &.drag-over {
      background: light-dark(rgba(198, 138, 63, 0.2), rgba(242, 196, 141, 0.22));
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
    display: inline-flex;
    align-items: center;
    gap: 1px;
    padding-right: 4px;
    opacity: 0;
    transition: opacity 110ms ease;
  }

  .row-act {
    width: 20px;
    height: 20px;
    border: none;
    border-radius: 5px;
    background: transparent;
    color: light-dark(#5b544a, #c7bfb2);
    font: inherit;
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
  }

  .node-children {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .bookmark-row {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 8px 4px calc(var(--depth, 1) * 12px + 10px);
    border: none;
    border-radius: 7px;
    background: transparent;
    color: light-dark(#443e36, #d4ccc0);
    font: inherit;
    font-size: 12px;
    text-align: left;
    cursor: pointer;
    transition: background-color 100ms ease;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.055), rgba(255, 255, 255, 0.07));
      color: light-dark(#1b1712, #ffffff);
    }

    &.active {
      background: light-dark(rgba(198, 138, 63, 0.16), rgba(242, 196, 141, 0.16));
      color: light-dark(#1b1712, #fff8ec);
      font-weight: 600;
    }
  }

  .bm-glyph {
    font-size: 10.5px;
    color: light-dark(#8a7d6c, #9a9081);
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
    color: light-dark(#8b8276, #8f8679);
    max-width: 68px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .empty-add-btn {
    border: none;
    background: transparent;
    padding: 3px 8px 4px calc(var(--depth, 1) * 12px + 14px);
    font: inherit;
    font-size: 11px;
    font-weight: 600;
    color: light-dark(#7c684e, #b8a78f);
    text-align: left;
    cursor: pointer;
    border-radius: 6px;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.05), rgba(255, 255, 255, 0.06));
      color: light-dark(#1b1712, #ffffff);
    }
  }

  .inline-row-form {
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

  .mini-save,
  .mini-cancel {
    width: 22px;
    height: 22px;
    border-radius: 6px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.2), rgba(239, 228, 207, 0.2));
    background: light-dark(#f2e6d3, #332d26);
    color: light-dark(#1b1712, #f4efe5);
    font: inherit;
    font-size: 12px;
    cursor: pointer;
    flex-shrink: 0;

    &:disabled {
      opacity: 0.45;
      cursor: default;
    }
  }

  .mini-cancel {
    background: transparent;
  }

  .inline-err {
    margin: 0;
    padding: 1px 6px 3px calc(var(--depth, 0) * 12px + 8px);
    font-size: 11px;
    font-weight: 600;
    color: light-dark(#9a4319, #efb27d);
  }
</style>
