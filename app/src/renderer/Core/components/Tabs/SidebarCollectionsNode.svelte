<svelte:options runes={true} />

<script lang="ts">
  import { fromStore } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { HTMLDragZone, type DragculaDragEvent } from '@deta/dragcula'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)
  import { DragTypeNames, type DragTypes } from '@deta/types'
  import type { TabItem } from '@deta/services/tabs'
  import { matchesCollectionLinkTab } from '@deta/services/views'
  import type { SurfCollectionItem } from '@deta/services/ipc'
  import {
    closeContextMenu,
    CONTEXT_MENU_KEY,
    contextMenu,
    openContextMenu,
    type CtxItem
  } from '@deta/ui'
  import { siteIconsStore, siteIconSrc, requestSiteIcon } from '../../stores/siteIcons'
  import { endSplitDrag, startSplitDrag } from '../../stores/splitDrag'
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
    onPinLink,
    onRemoveLink,
    onMoveLinkToRoot,
    onSaveActiveTab,
    onDropTabData,
    onStartAddLink,
    onStartCreateSubfolder,
    onStartRename,
    onStartRenameLink,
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
    onPinLink?: (item: SurfCollectionItem) => void
    onRemoveLink: (itemId: string) => void
    onMoveLinkToRoot?: (itemId: string) => void
    onSaveActiveTab: (collectionId: string) => void
    onDropTabData: (
      payload: { tabId?: string; url?: string; title?: string; itemId?: string },
      collectionId: string
    ) => void
    onStartAddLink: (collectionId: string) => void
    onStartCreateSubfolder: (parentId: string) => void
    onStartRename: (collection: SidebarCollectionTreeNode['collection']) => void
    onStartRenameLink: (item: SurfCollectionItem) => void
    onDeleteCollection: (collectionId: string) => void
    inlineForm?: {
      mode: 'create-sub' | 'rename' | 'add-link' | 'rename-link'
      targetId: string
    } | null
    inlineName?: string
    inlineError?: string
    inlineBusy?: boolean
    onInlineNameChange: (value: string) => void
    onSubmitInline: (e: Event) => void
    onCancelInline: () => void
  } = $props()

  let nativeDragOver = $state(false)
  let failedFavicons = $state<Record<string, boolean>>({})

  const focusOnMount = (el: HTMLInputElement) => {
    requestAnimationFrame(() => {
      el.focus()
      el.select()
    })
  }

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
          title: draggedTab.customTitle || draggedTab.view?.titleValue || ''
        },
        node.collection.id
      )
    }
    dragEvent.continue()
    cleanupDropIndicators()
  }

  const handleLinkDragStart = (e: DragEvent, item: SurfCollectionItem) => {
    if (!e.dataTransfer) return
    e.dataTransfer.effectAllowed = 'copyMove'
    e.dataTransfer.setData('application/x-nitorel-collection-item-id', item.id)
    e.dataTransfer.setData('text/uri-list', item.url)
    e.dataTransfer.setData('text/plain', item.url)
    startSplitDrag({ url: item.url, title: item.title })
  }

  const handleNativeDragOver = (e: DragEvent) => {
    if (
      !e.dataTransfer?.types.includes('application/x-nitorel-tab-id') &&
      !e.dataTransfer?.types.includes('text/uri-list')
    ) {
      return
    }
    e.preventDefault()
    e.dataTransfer.dropEffect = e.dataTransfer.types.includes(
      'application/x-nitorel-collection-item-id'
    )
      ? 'move'
      : 'copy'
    nativeDragOver = true
  }

  const handleNativeDragLeave = () => {
    nativeDragOver = false
  }

  const handleNativeDrop = (e: DragEvent) => {
    nativeDragOver = false
    const itemId = e.dataTransfer?.getData('application/x-nitorel-collection-item-id')
    if (itemId) {
      e.preventDefault()
      e.stopPropagation()
      onDropTabData({ itemId }, node.collection.id)
      return
    }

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
        return '#5a5248'
      default:
        return '#c68a3f'
    }
  })

  const isActiveUrl = (url: string) => {
    if (!activeUrl || !url) return false
    return matchesCollectionLinkTab(activeUrl, url)
  }

  const hostOf = (url: string) => {
    try {
      return new URL(url).hostname.replace(/^www\./, '')
    } catch {
      return ''
    }
  }

  const folderMenuItems = $derived.by<CtxItem[]>(() => {
    const list: CtxItem[] = []
    if (canSaveActiveTab) {
      list.push({
        type: 'action',
        icon: 'add',
        text: L('Etkin Sekmeyi Ekle', 'Add Active Tab'),
        action: () => onSaveActiveTab(node.collection.id)
      })
    }
    list.push({
      type: 'action',
      icon: 'link',
      text: L('Bağlantı (URL) Ekle', 'Add Link (URL)'),
      action: () => onStartAddLink(node.collection.id)
    })
    if (node.depth < 5) {
      list.push({
        type: 'action',
        icon: 'folder',
        text: L('Alt Klasör Oluştur', 'Create Subfolder'),
        action: () => onStartCreateSubfolder(node.collection.id)
      })
    }
    if (node.totalCount > 0) {
      list.push({
        type: 'action',
        icon: 'external-link',
        text: L('Tümünü Sekme Olarak Aç', 'Open All in Tabs'),
        action: () => onOpenAllLinks(collectSubtreeLinks(node))
      })
    }
    list.push({
      type: 'action',
      icon: 'edit',
      text: L('Klasörü Yeniden Adlandır', 'Rename Folder'),
      action: () => onStartRename(node.collection)
    })
    list.push({
      type: 'action',
      icon: 'trash',
      kind: 'danger',
      text: L('Koleksiyonu Sil', 'Delete Collection'),
      action: () => onDeleteCollection(node.collection.id)
    })
    return list
  })

  const linkMenuItems = (item: SurfCollectionItem): CtxItem[] => {
    const list: CtxItem[] = [
      {
        type: 'action',
        icon: 'edit',
        text: L('Adını Düzenle', 'Edit Name'),
        action: () => onStartRenameLink(item)
      },
      {
        type: 'action',
        icon: 'external-link',
        text: L('Yeni Sekmede Aç', 'Open in New Tab'),
        action: () => onOpenLink(item, true)
      }
    ]
    if (onPinLink) {
      list.push({
        type: 'action',
        icon: 'pin',
        text: L('Sabit Sekme Olarak Aç', 'Open as Pinned Tab'),
        action: () => onPinLink(item)
      })
    }
    if (onMoveLinkToRoot && item.collectionId) {
      list.push({
        type: 'action',
        icon: 'arrow.up',
        text: L('Klasörden Çıkar (Kök Dizine)', 'Move Out of Folder (to Root)'),
        action: () => onMoveLinkToRoot(item.id)
      })
    }
    list.push({
      type: 'action',
      icon: 'trash',
      kind: 'danger',
      text: L('Yer İminden Çıkar', 'Remove Bookmark'),
      action: () => onRemoveLink(item.id)
    })
    return list
  }

  const openMenuAtButton = (e: MouseEvent, items: CtxItem[], key: string) => {
    e.stopPropagation()
    if ($CONTEXT_MENU_KEY === key) {
      closeContextMenu()
      return
    }
    const trigger = e.currentTarget as HTMLElement
    const rect = trigger.getBoundingClientRect()
    void openContextMenu({
      x: Math.round(rect.left),
      y: Math.round(rect.bottom + 4),
      targetEl: trigger,
      items,
      key,
      useOverlay: true
    })
  }
</script>

<div class="col-node" data-surf-collection-id={node.collection.id}>
  {#if isRenamingHere}
    <form class="inline-row-form" style:--depth={node.depth} onsubmit={onSubmitInline}>
      <input
        type="text"
        use:focusOnMount
        value={inlineName}
        oninput={(e) => onInlineNameChange((e.currentTarget as HTMLInputElement).value)}
        onkeydown={(e) => {
          if (e.key === 'Escape') onCancelInline()
        }}
        placeholder={L('Koleksiyon adı…', 'Collection name…')}
        maxlength="80"
        aria-label={L('Koleksiyonu yeniden adlandır', 'Rename collection')}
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
      class:expanded={isExpanded}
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
      {@attach contextMenu({
        canOpen: true,
        items: folderMenuItems
      })}
    >
      <button
        type="button"
        class="folder-main"
        aria-expanded={isExpanded}
        onclick={() => onToggleExpand(node.collection.id)}
        title={node.collection.name}
      >
        <svg
          class="chev"
          class:open={isExpanded}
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
        <svg
          class="folder-icon"
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke={colorToken}
          stroke-width="1.9"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
        </svg>
        <span class="folder-name">{node.collection.name}</span>
        {#if node.totalCount > 0}
          <span class="folder-count">{node.totalCount}</span>
        {/if}
      </button>

      <!-- In-flow hover actions (never positioned over the folder name) -->
      <div class="row-actions">
        <button
          type="button"
          class="row-act"
          data-col-quick-add={node.collection.id}
          title={canSaveActiveTab
            ? L('Etkin sekmeyi bu koleksiyona ekle', 'Add active tab to this collection')
            : L('Bağlantı ekle', 'Add link')}
          aria-label={canSaveActiveTab
            ? L(
                `Etkin sekmeyi ${node.collection.name} koleksiyonuna ekle`,
                `Add active tab to ${node.collection.name} collection`
              )
            : L(
                `${node.collection.name} koleksiyonuna bağlantı ekle`,
                `Add link to ${node.collection.name} collection`
              )}
          onclick={(e) => {
            e.stopPropagation()
            if (canSaveActiveTab) onSaveActiveTab(node.collection.id)
            else onStartAddLink(node.collection.id)
          }}
        >
          +
        </button>
        <button
          type="button"
          class="row-act ignore-click-outside"
          data-col-menu={node.collection.id}
          title={L('Koleksiyon seçenekleri', 'Collection options')}
          aria-label={L(`${node.collection.name} seçenekleri`, `${node.collection.name} options`)}
          onclick={(e) => openMenuAtButton(e, folderMenuItems, `col-${node.collection.id}`)}
        >
          ⋯
        </button>
      </div>
    </div>
  {/if}

  {#if isCreatingSubHere}
    <form class="inline-row-form" style:--depth={node.depth + 1} onsubmit={onSubmitInline}>
      <input
        type="text"
        use:focusOnMount
        value={inlineName}
        oninput={(e) => onInlineNameChange((e.currentTarget as HTMLInputElement).value)}
        onkeydown={(e) => {
          if (e.key === 'Escape') onCancelInline()
        }}
        placeholder={L('Alt klasör adı…', 'Subfolder name…')}
        maxlength="80"
        aria-label={L('Yeni alt klasör adı', 'New subfolder name')}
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
        use:focusOnMount
        value={inlineName}
        oninput={(e) => onInlineNameChange((e.currentTarget as HTMLInputElement).value)}
        onkeydown={(e) => {
          if (e.key === 'Escape') onCancelInline()
        }}
        placeholder={L('x.com veya https://…', 'x.com or https://…')}
        maxlength="1000"
        aria-label={L('Koleksiyona eklenecek web adresi', 'Web address to add to collection')}
      />
      <button type="submit" class="mini-save" disabled={inlineBusy || !inlineName.trim()}>✓</button>
      <button type="button" class="mini-cancel" onclick={onCancelInline}>×</button>
    </form>
    {#if inlineError}
      <p class="inline-err" style:--depth={node.depth + 1} role="alert">{inlineError}</p>
    {/if}
  {/if}

  {#if isExpanded}
    <div
      class="node-children"
      style:--depth={node.depth}
      ondragover={handleNativeDragOver}
      ondragleave={handleNativeDragLeave}
      ondrop={handleNativeDrop}
    >
      {#each node.children as child (child.collection.id)}
        <Self
          node={child}
          {expandedIds}
          {activeUrl}
          {canSaveActiveTab}
          {onToggleExpand}
          {onOpenLink}
          {onOpenAllLinks}
          {onPinLink}
          {onRemoveLink}
          {onMoveLinkToRoot}
          {onSaveActiveTab}
          {onDropTabData}
          {onStartAddLink}
          {onStartCreateSubfolder}
          {onStartRename}
          {onStartRenameLink}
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
        {#if inlineForm?.mode === 'rename-link' && inlineForm.targetId === item.id}
          <form class="inline-row-form" style:--depth={node.depth + 1} onsubmit={onSubmitInline}>
            <input
              type="text"
              use:focusOnMount
              value={inlineName}
              oninput={(e) => onInlineNameChange((e.currentTarget as HTMLInputElement).value)}
              onkeydown={(e) => {
                if (e.key === 'Escape') onCancelInline()
              }}
              placeholder={L('Site adı…', 'Site name…')}
              maxlength="200"
              aria-label={L('Site adını düzenle', 'Edit site name')}
            />
            <button type="submit" class="mini-save" disabled={inlineBusy || !inlineName.trim()}>
              ✓
            </button>
            <button type="button" class="mini-cancel" onclick={onCancelInline}>×</button>
          </form>
          {#if inlineError}
            <p class="inline-err" style:--depth={node.depth + 1} role="alert">{inlineError}</p>
          {/if}
        {:else}
          {@const faviconSrc = siteIconSrc(item.url, $siteIconsStore)}
          {@const host = hostOf(item.url)}
          {@const itemMenu = linkMenuItems(item)}
          <div
            class="link-row"
            class:active={isActiveUrl(item.url)}
            data-col-link-id={item.id}
            {@attach contextMenu({
              canOpen: true,
              items: itemMenu
            })}
          >
            <button
              type="button"
              class="link-main"
              draggable="true"
              ondragstart={(e) => handleLinkDragStart(e, item)}
              ondragend={() => endSplitDrag()}
              title={`${item.title}\n${item.url}`}
              onclick={(e) => onOpenLink(item, e.ctrlKey || e.metaKey || e.shiftKey)}
              onauxclick={(e) => {
                if (e.button === 1) onOpenLink(item, true)
              }}
            >
              <span class="bm-favicon" aria-hidden="true">
                {#if faviconSrc && !failedFavicons[faviconSrc]}
                  <img
                    src={faviconSrc}
                    alt=""
                    draggable="false"
                    onerror={() => {
                      failedFavicons = { ...failedFavicons, [faviconSrc]: true }
                      requestSiteIcon(item.url)
                    }}
                  />
                {:else}
                  <svg
                    viewBox="0 0 24 24"
                    width="15"
                    height="15"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.8"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <circle cx="12" cy="12" r="9" />
                    <path
                      d="M3.6 9h16.8M3.6 15h16.8M12 3a13.5 13.5 0 0 0 0 18M12 3a13.5 13.5 0 0 1 0 18"
                    />
                  </svg>
                {/if}
              </span>
              <span class="bm-title">{item.title}</span>
              {#if host}
                <span class="bm-host">{host}</span>
              {/if}
            </button>

            <!-- In-flow hover actions replace hostname cleanly with zero overlap -->
            <div class="link-actions">
              {#if onPinLink}
                <button
                  type="button"
                  class="link-act"
                  data-col-link-pin={item.id}
                  title={L('Sabit sekme olarak aç', 'Open as pinned tab')}
                  aria-label={L(
                    `${item.title} sabit sekme olarak aç`,
                    `Open ${item.title} as pinned tab`
                  )}
                  onclick={(e) => {
                    e.stopPropagation()
                    onPinLink(item)
                  }}
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="13"
                    height="13"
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
                </button>
              {/if}
              <button
                type="button"
                class="link-act ignore-click-outside"
                data-col-link-menu={item.id}
                title={L('Bağlantı seçenekleri', 'Link options')}
                aria-label={L(`${item.title} seçenekleri`, `${item.title} options`)}
                onclick={(e) => openMenuAtButton(e, itemMenu, `lnk-${item.id}`)}
              >
                ⋯
              </button>
            </div>
          </div>
        {/if}
      {/each}

      {#if node.children.length === 0 && node.items.length === 0 && !isCreatingSubHere && !isAddingLinkHere}
        <button
          type="button"
          class="empty-add-btn"
          onclick={() => onStartAddLink(node.collection.id)}
        >
          {L('Sekme sürükle veya + bağlantı ekle', 'Drag a tab or + add link')}
        </button>
      {/if}
    </div>
  {/if}
</div>

<style lang="scss">
  .col-node {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .folder-row {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 0 4px;
    min-height: 34px;
    border-radius: 9px;
    transition:
      background-color 110ms ease,
      outline-color 110ms ease;

    &.expanded {
      background: light-dark(rgba(27, 23, 18, 0.045), rgba(255, 255, 255, 0.055));
    }

    &:hover,
    &:focus-within {
      background: light-dark(rgba(27, 23, 18, 0.07), rgba(255, 255, 255, 0.085));

      .row-actions {
        display: inline-flex;
      }
    }

    &.drag-over,
    &:global([data-drag-target='true']) {
      background: light-dark(rgba(224, 122, 63, 0.2), rgba(240, 149, 89, 0.22));
      outline: 1.5px dashed light-dark(#e07a3f, #f09559);
      outline-offset: -1px;
    }
  }

  .folder-main {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 6px 4px;
    border: none;
    background: transparent;
    color: light-dark(#1b1712, #f4efe5);
    font: inherit;
    font-size: 13.5px;
    font-weight: 550;
    text-align: left;
    cursor: pointer;

    .folder-row.expanded & {
      font-weight: 650;
    }

    &:focus-visible {
      outline: 1.5px solid light-dark(#e07a3f, #f09559);
      outline-offset: -1px;
      border-radius: 7px;
    }
  }

  .chev {
    color: light-dark(#7c7366, #9d9486);
    flex-shrink: 0;
    transition: transform 120ms ease;

    &.open {
      transform: rotate(90deg);
      color: light-dark(#1b1712, #f4efe5);
    }
  }

  .folder-icon {
    flex-shrink: 0;
  }

  .folder-name {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .folder-count {
    font-size: 11.5px;
    font-weight: 600;
    color: light-dark(#6d6253, #b5ab9c);
    background: light-dark(rgba(27, 23, 18, 0.075), rgba(255, 255, 255, 0.1));
    padding: 1px 7px;
    border-radius: 999px;
    line-height: 1.35;
    flex-shrink: 0;
  }

  .row-actions {
    display: none;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
  }

  .row-act {
    width: 24px;
    height: 24px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: light-dark(#5b544a, #c7bfb2);
    font-size: 15px;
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
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 1px;
    margin-left: 14px;
    padding-left: 10px;
    border-left: 1px solid light-dark(rgba(27, 23, 18, 0.12), rgba(239, 228, 207, 0.14));
  }

  .link-row {
    display: flex;
    align-items: center;
    gap: 4px;
    min-height: 32px;
    padding: 0 4px;
    border-radius: 8px;
    transition: background-color 100ms ease;

    &:hover,
    &:focus-within {
      background: light-dark(rgba(27, 23, 18, 0.06), rgba(255, 255, 255, 0.075));

      .bm-host {
        display: none;
      }

      .link-actions {
        display: inline-flex;
      }
    }

    &.active {
      background: light-dark(rgba(255, 253, 248, 0.95), rgba(58, 53, 45, 0.85));
      box-shadow: inset 0 0 0 1px light-dark(rgba(224, 122, 63, 0.45), rgba(240, 149, 89, 0.45));
    }
  }

  .link-main {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 4px;
    border: none;
    background: transparent;
    color: light-dark(#2b261f, #e7dfd3);
    font: inherit;
    font-size: 13px;
    font-weight: 500;
    text-align: left;
    cursor: pointer;

    .link-row.active & {
      color: light-dark(#1b1712, #fff);
      font-weight: 600;
    }
  }

  .bm-favicon {
    width: 16px;
    height: 16px;
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: light-dark(#7c7366, #9d9486);

    img {
      width: 16px;
      height: 16px;
      object-fit: contain;
      border-radius: 3px;
      display: block;
    }
  }

  .bm-title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .bm-host {
    font-size: 11.5px;
    color: light-dark(#8a7f70, #8f8678);
    flex-shrink: 0;
    max-width: 82px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .link-actions {
    display: none;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
  }

  .link-act {
    width: 24px;
    height: 24px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: light-dark(#6c6356, #b5ab9c);
    font-size: 14px;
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

  .empty-add-btn {
    margin: 2px 4px;
    padding: 5px 8px;
    border: none;
    border-radius: 7px;
    background: transparent;
    color: light-dark(#7c7366, #9d9486);
    font: inherit;
    font-size: 12px;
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
    padding: 4px 4px;

    input {
      flex: 1;
      min-width: 0;
      padding: 5px 8px;
      border-radius: 7px;
      border: 1px solid light-dark(rgba(27, 23, 18, 0.22), rgba(255, 255, 255, 0.22));
      background: light-dark(#fff, #1d1a16);
      color: light-dark(#1b1712, #f4efe5);
      font: inherit;
      font-size: 13px;
      outline: none;

      &:focus {
        border-color: light-dark(#e07a3f, #f09559);
      }
    }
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
    margin: 0 6px 2px;
    font-size: 12px;
    color: light-dark(#9f2323, #f3a1a1);
  }
</style>
