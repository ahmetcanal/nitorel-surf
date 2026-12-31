<svelte:options runes={true} />

<script lang="ts">
  import { useTabs, TabItem } from '@deta/services/tabs'
  import { type CtxItem, contextMenu } from '@deta/ui'
  import { Icon } from '@deta/icons'
  import { getCleanHostname } from '@deta/utils'
  import { siteIconsStore, siteIconSrc, requestSiteIcon } from '../../stores/siteIcons'
  import { ViewType } from '@deta/services/views'
  import { endSplitDrag, startSplitDrag } from '../../stores/splitDrag'
  import { pipViewIdStore } from '../../stores/pip'
  import { fromStore } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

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
  const isMediaPlaying = tab.view.isMediaPlaying
  const isAudioMuted = tab.view.isAudioMuted
  const pipViewId = fromStore(pipViewIdStore)
  const showAudioBadge = $derived($isMediaPlaying || $isAudioMuted)
  const isInPip = $derived(pipViewId.current === tab.view.id)

  function handleToggleMute(event: MouseEvent | KeyboardEvent) {
    event.stopPropagation()
    event.preventDefault()
    void tab.view.toggleAudioMuted()
  }

  const hostname = $derived(getCleanHostname($url))
  const displayTitle = $derived(tab.customTitle || $title || hostname || L('Sekme', 'Tab'))
  const tooltipText = $derived(
    hostname && displayTitle.toLowerCase() !== hostname.toLowerCase()
      ? `${displayTitle}\n${hostname}`
      : displayTitle
  )
  const isInternal = $derived(/^surf(-internal)?:/.test($url ?? ''))
  const iconSrc = $derived.by(() => {
    if ($faviconURL) return $faviconURL
    return siteIconSrc($url, $siteIconsStore)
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
    event.dataTransfer?.setData('text/plain', tab.view.urlValue || tab.id)
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'copyMove'
    }
    startSplitDrag({ tabId: tab.id, title: displayTitle })
  }

  function handleDragEnd() {
    dragOverTile = false
    endSplitDrag()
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

  const items = $derived.by<CtxItem[]>(() => {
    const list: CtxItem[] = [
      {
        type: 'action',
        icon: 'edit',
        text: L('Adını Düzenle', 'Edit Name'),
        action: () => onRequestRename?.(tab)
      },
      {
        type: 'action',
        icon: 'reload',
        text: L('Sekmeyi Yenile', 'Reload Tab'),
        action: () => tab.view.webContents?.reload()
      },
      {
        type: 'action',
        icon: 'copy',
        text: L('Adresi Kopyala', 'Copy URL'),
        action: () => tab.copyURL()
      }
    ]
    if ($isMediaPlaying || $isAudioMuted || $type === ViewType.Page) {
      list.push({
        type: 'action',
        icon: $isAudioMuted ? 'unmute' : 'mute',
        text: $isAudioMuted
          ? L('Sekmenin Sesini Aç', 'Unmute Tab')
          : L('Sekmeyi Sessize Al', 'Mute Tab'),
        action: () => void tab.view.toggleAudioMuted()
      })
    }
    if ($isMediaPlaying || $type === ViewType.Page) {
      list.push({
        type: 'action',
        icon: 'sidebar.right',
        text: isInPip
          ? L('Küçük Pencereden Geri Al (PiP)', 'Exit Picture-in-Picture (PiP)')
          : L('Küçük Pencerede Oynat (PiP)', 'Play in Picture-in-Picture (PiP)'),
        action: () => void window.api.togglePictureInPicture({ viewId: tab.view.id })
      })
    }
    if (tabsService.activeTab && tabsService.activeTab.id !== tab.id) {
      list.push({
        type: 'action',
        icon: 'sidebar.right',
        text: L('Yan Yana Böl (Bölmeye Ekle)', 'Split Side by Side (Add Pane)'),
        action: () => {
          window.dispatchEvent(
            new CustomEvent('surf:add-split-pane', {
              detail: { tabId: tab.id }
            })
          )
        }
      })
    }
    list.push(
      {
        type: 'action',
        icon: 'pinned-off',
        text: L('Sabitlemeyi Kaldır', 'Unpin Tab'),
        action: async () => {
          await tab.unpin()
          const pinnedCount = tabsService.tabs.filter((t) => t.pinned).length
          await tabsService.reorderTab(tab.id, pinnedCount)
        }
      },
      {
        type: 'action',
        icon: 'close',
        text: L('Sekmeyi Kapat', 'Close Tab'),
        action: () => tabsService.delete(tab.id, true)
      }
    )
    return list
  })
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
  ondragend={handleDragEnd}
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
          requestSiteIcon($url)
        }}
      />
    {:else}
      <Icon name={isInternal ? 'face' : 'world'} size="20px" />
    {/if}
  </span>
  {#if showAudioBadge}
    <span
      class="pinned-audio-badge"
      class:muted={$isAudioMuted}
      role="button"
      tabindex="0"
      data-pinned-audio-toggle={tab.id}
      title={$isAudioMuted
        ? L('Sekmenin sesini aç', 'Unmute tab')
        : L('Sekmeyi sessize al', 'Mute tab')}
      aria-label={$isAudioMuted
        ? L(`${displayTitle} sekmesinin sesini aç`, `Unmute ${displayTitle} tab`)
        : L(`${displayTitle} sekmesini sessize al`, `Mute ${displayTitle} tab`)}
      onclick={handleToggleMute}
      onkeydown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') handleToggleMute(e)
      }}
    >
      <Icon name={$isAudioMuted ? 'mute' : 'unmute'} size="10px" />
    </span>
  {/if}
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

  .pinned-audio-badge {
    position: absolute;
    right: 3px;
    bottom: 3px;
    width: 16px;
    height: 16px;
    border-radius: 999px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: light-dark(#fffdf9, #2b261f);
    border: 1px solid light-dark(rgba(224, 122, 63, 0.45), rgba(240, 149, 89, 0.5));
    color: light-dark(#e07a3f, #f09559);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.16);

    &.muted {
      color: light-dark(#8e8476, #9d9486);
      border-color: light-dark(rgba(27, 23, 18, 0.2), rgba(239, 228, 207, 0.22));
    }

    &:hover {
      background: light-dark(#f6ead8, #3d362c);
    }
  }
</style>
