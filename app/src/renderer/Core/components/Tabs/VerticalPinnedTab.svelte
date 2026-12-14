<svelte:options runes={true} />

<script lang="ts">
  import { useTabs, TabItem } from '@deta/services/tabs'
  import { type CtxItem, contextMenu } from '@deta/ui'
  import { Icon } from '@deta/icons'
  import { getCleanHostname } from '@deta/utils'
  import { siteFavicon } from '@deta/utils/browser'
  import { ViewType } from '@deta/services/views'

  let {
    tab,
    active,
    onRequestRename,
    onReorderPinned
  }: {
    tab: TabItem
    active: boolean
    onRequestRename?: (tab: TabItem) => void
    onReorderPinned?: (sourceTabId: string, targetTabId: string) => void
  } = $props()

  const tabsService = useTabs()

  const title = tab.view.title
  const url = tab.view.url
  const faviconURL = tab.view.faviconURL
  const type = tab.view.type

  const hostname = $derived(getCleanHostname($url))
  const displayTitle = $derived(tab.customTitle || $title || hostname || 'Sekme')
  const tooltipText = $derived(
    hostname && displayTitle.toLowerCase() !== hostname.toLowerCase()
      ? `${displayTitle}\n${hostname}`
      : displayTitle
  )
  const isInternal = $derived(/^surf(-internal)?:/.test($url ?? ''))
  const iconSrc = $derived.by(() => {
    if ($faviconURL) return $faviconURL
    return siteFavicon($url)
  })

  let imgFailed = $state(false)
  let dragOverTile = $state(false)

  $effect(() => {
    void iconSrc
    imgFailed = false
  })

  function handleClick() {
    tabsService.setActiveTab(tab.id, true)
  }

  function handleDragStart(event: DragEvent) {
    event.dataTransfer?.setData('application/x-nitorel-pinned-tab-id', tab.id)
    event.dataTransfer?.setData('application/x-nitorel-tab-id', tab.id)
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move'
    }
  }

  function handleDragOver(event: DragEvent) {
    if (!event.dataTransfer?.types.includes('application/x-nitorel-pinned-tab-id')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    dragOverTile = true
  }

  function handleDragLeave() {
    dragOverTile = false
  }

  function handleDrop(event: DragEvent) {
    dragOverTile = false
    const sourceId = event.dataTransfer?.getData('application/x-nitorel-pinned-tab-id')
    if (!sourceId || sourceId === tab.id) return
    event.preventDefault()
    event.stopPropagation()
    onReorderPinned?.(sourceId, tab.id)
  }

  const items = $derived<CtxItem[]>([
    {
      type: 'action',
      icon: 'edit',
      text: 'Adını Düzenle',
      action: () => onRequestRename?.(tab)
    },
    {
      type: 'action',
      icon: 'reload',
      text: 'Sekmeyi Yenile',
      action: () => tab.view.webContents?.reload()
    },
    {
      type: 'action',
      icon: 'copy',
      text: 'Adresi Kopyala',
      action: () => tab.copyURL()
    },
    {
      type: 'action',
      icon: 'pinned-off',
      text: 'Sabitlemeyi Kaldır',
      action: async () => {
        await tab.unpin()
        const pinnedCount = tabsService.tabs.filter((t) => t.pinned).length
        await tabsService.reorderTab(tab.id, pinnedCount)
      }
    },
    {
      type: 'action',
      icon: 'close',
      text: 'Sekmeyi Kapat',
      action: () => tabsService.delete(tab.id, true)
    }
  ])
</script>

<button
  id="tab-{tab.id}"
  type="button"
  data-tab-id="tab-{tab.id}"
  data-pinned-tab-tile={tab.id}
  class="pinned-tile"
  class:active
  class:drag-over={dragOverTile}
  title={tooltipText}
  aria-label={displayTitle}
  aria-current={active ? 'page' : undefined}
  draggable="true"
  onclick={handleClick}
  ondragstart={handleDragStart}
  ondragover={handleDragOver}
  ondragleave={handleDragLeave}
  ondrop={handleDrop}
  {@attach contextMenu({
    canOpen: true,
    items
  })}
>
  <span class="tile-favicon" aria-hidden="true">
    {#if $type === ViewType.Resource}
      <Icon name="note" size="20px" />
    {:else if $type === ViewType.Notebook}
      <Icon name="notebook" size="20px" />
    {:else if iconSrc && !imgFailed}
      <img
        src={iconSrc}
        alt=""
        draggable="false"
        onerror={() => {
          imgFailed = true
        }}
      />
    {:else}
      <Icon name={isInternal ? 'face' : 'world'} size="20px" />
    {/if}
  </span>
</button>

<style lang="scss">
  .pinned-tile {
    position: relative;
    width: 100%;
    aspect-ratio: 1;
    min-height: 38px;
    padding: 0;
    border-radius: 12px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.1), rgba(239, 228, 207, 0.14));
    background: light-dark(rgba(255, 253, 248, 0.85), rgba(45, 41, 35, 0.72));
    box-shadow:
      0 1px 2px light-dark(rgba(27, 23, 18, 0.05), rgba(0, 0, 0, 0.25)),
      inset 0 1px 0 light-dark(rgba(255, 255, 255, 0.75), rgba(255, 255, 255, 0.06));
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    user-select: none;
    app-region: no-drag;
    transition:
      transform 110ms ease,
      border-color 120ms ease,
      background-color 120ms ease,
      box-shadow 120ms ease;

    &:hover {
      background: light-dark(#fffdf9, rgba(58, 53, 45, 0.9));
      border-color: light-dark(rgba(27, 23, 18, 0.22), rgba(239, 228, 207, 0.28));
      box-shadow: 0 2px 6px light-dark(rgba(27, 23, 18, 0.08), rgba(0, 0, 0, 0.35));
      transform: translateY(-1px);
    }

    &.active {
      background: light-dark(#fffdf9, rgba(58, 51, 43, 0.96));
      border-color: light-dark(#e07a3f, #f09559);
      box-shadow:
        0 0 0 2px light-dark(rgba(224, 122, 63, 0.2), rgba(240, 149, 89, 0.24)),
        0 2px 8px light-dark(rgba(224, 122, 63, 0.16), rgba(0, 0, 0, 0.4));
    }

    &.drag-over {
      border-color: light-dark(#e07a3f, #f09559);
      border-style: dashed;
      background: light-dark(rgba(224, 122, 63, 0.14), rgba(240, 149, 89, 0.18));
    }

    &:focus-visible {
      outline: 2px solid light-dark(#e07a3f, #f09559);
      outline-offset: 1px;
    }
  }

  .tile-favicon {
    width: 22px;
    height: 22px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: light-dark(#3b352d, #e7dfd3);

    img {
      width: 22px;
      height: 22px;
      object-fit: contain;
      border-radius: 4px;
      display: block;
    }
  }
</style>
