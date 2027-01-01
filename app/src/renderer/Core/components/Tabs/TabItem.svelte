<script lang="ts">
  import { useTabs, TabItem } from '@deta/services/tabs'
  import {
    extractTabSleepHost,
    isHostInSleepAllowlist,
    toggleTabSleepAllowlist
  } from '@deta/services/tabs'
  import { useConfig } from '@deta/services'
  import { Favicon, Button, type CtxItem, contextMenu } from '@deta/ui'
  import { Icon } from '@deta/icons'
  import { HTMLDragItem, DragData } from '@deta/dragcula'
  import { DragTypeNames } from '@deta/types'
  import { copyToClipboard, getCleanHostname } from '@deta/utils'
  import { useBrowser } from '@deta/services/browser'
  import { ViewType } from '@deta/services/views'
  import { formatMarkdownLink } from '../NavigationBar/addressAutocomplete'
  import { endSplitDrag, startSplitDrag } from '../../stores/splitDrag'
  import {
    splitViewStore,
    findSplitGroupForTab,
    removeSplitTab,
    dissolveSplitGroup
  } from '../../stores/splitView'
  import { pipViewIdStore } from '../../stores/pip'
  import { fromStore } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

  let {
    tab,
    active,
    width,
    collapsed = false,
    squished = false,
    showCloseButton = true,
    isResizing = false
  }: {
    tab: TabItem
    active: boolean
    width?: number
    collapsed?: boolean
    squished?: boolean
    showCloseButton?: boolean
    isResizing?: boolean
  } = $props()

  const tabsService = useTabs()
  const browser = useBrowser()
  const config = useConfig()

  const title = tab.view.title
  const url = tab.view.url
  const faviconURL = tab.view.faviconURL
  const type = tab.view.type
  const stateIndicator = $derived(tab?.stateIndicator)

  let sleepAllowlist = $state<string[]>([])
  let mediaPlaying = $state(false)
  let audioMuted = $state(false)

  $effect(() => {
    const unsubSettings = config.settings.subscribe((next) => {
      sleepAllowlist = Array.isArray(next?.tab_sleep_allowlist) ? next.tab_sleep_allowlist : []
    })
    const unsubMedia = tab.view.isMediaPlaying.subscribe((v) => {
      mediaPlaying = Boolean(v)
    })
    const unsubMuted = tab.view.isAudioMuted.subscribe((v) => {
      audioMuted = Boolean(v)
    })
    return () => {
      unsubSettings()
      unsubMedia()
      unsubMuted()
    }
  })

  const pipViewId = fromStore(pipViewIdStore)
  const splitView = fromStore(splitViewStore)
  const hostname = $derived(getCleanHostname($url))
  const sleepHost = $derived(extractTabSleepHost($url))
  const isSleepExempt = $derived(isHostInSleepAllowlist($url, sleepAllowlist))
  const isInPip = $derived(pipViewId.current === tab.view.id)
  const tabSplitGroup = $derived(findSplitGroupForTab(splitView.current, tab.id))

  function closeTab(userAction = false) {
    tabsService.delete(tab.id, userAction)
  }

  function duplicateTab() {
    const currentUrl = tab.view.urlValue || 'surf://surf/notebook'
    void tabsService.create(currentUrl, { active: true, activate: true })
  }

  function closeOtherTabs() {
    const others = tabsService.tabs.filter((t) => t.id !== tab.id && !t.pinned)
    for (const other of others) tabsService.delete(other.id, true)
  }

  function closeTabsToRight() {
    const idx = tabsService.tabs.findIndex((t) => t.id === tab.id)
    if (idx === -1) return
    const right = tabsService.tabs.slice(idx + 1).filter((t) => !t.pinned)
    for (const other of right) tabsService.delete(other.id, true)
  }

  function toggleNeverSleepHost() {
    if (!sleepHost) return
    const { list } = toggleTabSleepAllowlist(sleepAllowlist, sleepHost)
    void window.api?.updateUserConfigSettings?.({ tab_sleep_allowlist: list })
  }

  function handleAudioToggle(event: MouseEvent) {
    event.stopPropagation()
    void tab.view.toggleAudioMuted()
  }

  function handleClick() {
    tabsService.setActiveTab(tab.id, true)
  }

  function handleClose(event: MouseEvent) {
    event.stopPropagation()
    tabsService.delete(tab.id, true)
  }

  function handleAuxClick(event: MouseEvent) {
    if (event.button !== 1 || tab.pinned) return
    event.preventDefault()
    handleClose(event)
  }

  function handleMouseDown(event: MouseEvent) {
    if (event.button === 1 && !tab.pinned) {
      event.preventDefault()
    }
  }

  function handleDragStart(event: DragEvent) {
    event.dataTransfer?.setData('application/x-nitorel-tab-id', tab.id)
    event.dataTransfer?.setData('text/plain', tab.view.urlValue || tab.id)
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'copyMove'
    }
    startSplitDrag({
      tabId: tab.id,
      title: tab.customTitle || tab.view.titleValue || hostname || ''
    })
  }

  function handleDragEnd() {
    endSplitDrag()
  }

  const items = $derived.by<CtxItem[]>(() => {
    const list: CtxItem[] = [
      {
        type: 'action',
        icon: 'reload',
        text: L('Sekmeyi Yenile', 'Reload Tab'),
        action: () => tab.view.webContents?.reload()
      },
      {
        type: 'action',
        icon: 'add',
        text: L('Sekmeyi Çoğalt', 'Duplicate Tab'),
        action: () => duplicateTab()
      },
      {
        type: 'action',
        icon: 'copy',
        text: L('Adresi Kopyala', 'Copy URL'),
        action: () => tab.copyURL()
      },
      {
        type: 'action',
        icon: 'link',
        text: L('Markdown Bağlantısı Kopyala', 'Copy Markdown Link'),
        action: () => {
          const md = formatMarkdownLink(tab.view.titleValue || '', tab.view.urlValue || '')
          if (md) void copyToClipboard(md)
        }
      },
      {
        type: 'action',
        icon: 'sidebar.right',
        text: L('Kenar Çubuğunda Aç', 'Open in Sidebar'),
        action: () => browser.moveTabToSidebar(tab)
      },
      {
        type: 'action',
        icon: 'add',
        text: L('Yeni Pencerede Aç', 'Open in New Window'),
        action: () => void window.api?.openNormalWindow?.(tab.view.urlValue || undefined)
      },
      {
        type: 'action',
        icon: tab.pinned ? 'pinned-off' : 'pin',
        text: tab.pinned ? L('Sabitlemeyi Kaldır', 'Unpin Tab') : L('Sekmeyi Sabitle', 'Pin Tab'),
        action: async () => {
          if (tab.pinned) {
            await tab.unpin()
            const pinnedCount = tabsService.tabs.filter((t) => t.pinned).length
            tabsService.reorderTab(tab.id, pinnedCount)
          } else {
            await tab.pin()
            const pinnedCount = tabsService.tabs.filter((t) => t.pinned).length
            tabsService.reorderTab(tab.id, pinnedCount - 1)
          }
        }
      }
    ]

    if (mediaPlaying || audioMuted || $type === ViewType.Page) {
      list.push({
        type: 'action',
        icon: audioMuted ? 'unmute' : 'mute',
        text: audioMuted
          ? L('Sekmenin Sesini Aç', 'Unmute Tab')
          : L('Sekmeyi Sessize Al', 'Mute Tab'),
        action: () => void tab.view.toggleAudioMuted()
      })
    }

    if (mediaPlaying || $type === ViewType.Page) {
      list.push({
        type: 'action',
        icon: 'sidebar.right',
        text: isInPip
          ? L('Küçük Pencereden Geri Al (PiP)', 'Exit Picture-in-Picture (PiP)')
          : L('Küçük Pencerede Oynat (PiP)', 'Play in Picture-in-Picture (PiP)'),
        action: () => void window.api.togglePictureInPicture({ viewId: tab.view.id })
      })
    }

    if (tabSplitGroup) {
      list.push(
        {
          type: 'action',
          icon: 'sidebar.right',
          text: L('Bölünmüş Gruptan Çıkar', 'Remove from Split Group'),
          action: () => removeSplitTab(tab.id)
        },
        {
          type: 'action',
          icon: 'sidebar.right',
          text: L('Bölünmüş Grubu Ayır', 'Dissolve Split Group'),
          action: () => dissolveSplitGroup(tabSplitGroup.id)
        }
      )
    } else if (tabsService.activeTab && tabsService.activeTab.id !== tab.id) {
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

    if (sleepHost && $type === ViewType.Page) {
      list.push({
        type: 'action',
        icon: 'moon',
        text: isSleepExempt
          ? L('Bu Site Uyutulabilsin', 'Allow This Site to Sleep')
          : L('Bu Siteyi Hiç Uyutma', 'Never Sleep This Site'),
        action: () => toggleNeverSleepHost()
      })
    }

    list.push(
      {
        type: 'action',
        icon: 'close',
        text: L('Diğer Sekmeleri Kapat', 'Close Other Tabs'),
        action: () => closeOtherTabs()
      },
      {
        type: 'action',
        icon: 'close',
        text: L('Sağdaki Sekmeleri Kapat', 'Close Tabs to the Right'),
        action: () => closeTabsToRight()
      },
      {
        type: 'action',
        icon: 'close',
        text: L('Sekmeyi Kapat', 'Close Tab'),
        action: () => closeTab(true)
      }
    )

    return list
  })
</script>

<div
  id="tab-{tab.id}"
  data-tab-id="tab-{tab.id}"
  class="tab-item"
  class:active
  class:collapsed
  class:squished
  class:pinned={tab.pinned}
  class:state-visible={stateIndicator !== 'none'}
  class:no-transition={isResizing}
  style:--width={`${width ?? '0'}px`}
  style:--tab-id={`tab-${tab.id}`}
  onclick={handleClick}
  onauxclick={handleAuxClick}
  onmousedown={handleMouseDown}
  aria-hidden="true"
  draggable="true"
  {@attach contextMenu({
    canOpen: true,
    items
  })}
  use:HTMLDragItem.action={{
    id: `tab-${tab.id}`,
    data: (() => {
      const dragData = new DragData()
      dragData.setData(DragTypeNames.SURF_TAB, tab)
      return dragData
    })()
  }}
  ondragstart={handleDragStart}
  ondragend={handleDragEnd}
>
  <div class="tab-icon">
    {#if $type === ViewType.Resource}
      <Icon name="note" size="1.1rem" />
    {:else if $type === ViewType.Notebook}
      <Icon name="notebook" />
    {:else}
      <Favicon url={$faviconURL || $url} title={$title} />
    {/if}
  </div>

  {#if !collapsed && !squished && !tab.pinned}
    <span class="tab-title typo-tab-title">{$title || hostname || 'Untitled'}</span>
  {/if}

  {#if isInPip && !collapsed && !squished && !tab.pinned}
    <span
      class="pip-chip"
      title={L('Küçük Pencerede (PiP) açık', 'Open in Picture-in-Picture (PiP)')}>PiP</span
    >
  {:else if tabSplitGroup && !collapsed && !squished && !tab.pinned}
    <span class="split-chip" title={L('Bölünmüş görünüm grubunda', 'In split view group')}>⊞</span>
  {/if}

  {#if (mediaPlaying || audioMuted) && !collapsed && !squished && !tab.pinned}
    <button
      type="button"
      class="audio-button"
      class:muted={audioMuted}
      data-tab-audio-toggle={tab.id}
      title={audioMuted
        ? L('Sekmenin sesini aç', 'Unmute tab')
        : L('Sekmeyi sessize al', 'Mute tab')}
      aria-label={audioMuted
        ? L('Sekmenin sesini aç', 'Unmute tab')
        : L('Sekmeyi sessize al', 'Mute tab')}
      onclick={handleAudioToggle}
    >
      <Icon name={audioMuted ? 'mute' : 'unmute'} size="13px" />
    </button>
  {/if}

  {#if showCloseButton && !collapsed && !squished && !tab.pinned}
    <div class="close-button">
      <Button size="xs" square onclick={handleClose}>
        <Icon name="close" />
      </Button>
    </div>
  {/if}

  {#if stateIndicator === 'success'}
    <div class="state-indicator success">
      <Icon name="check" />
    </div>
  {/if}
</div>

<style lang="scss">
  .tab-item {
    position: relative;
    padding: 0.5rem 0.55rem;
    border-radius: 11px;
    user-select: none;
    overflow: hidden;
    display: flex;
    flex-shrink: 0;
    gap: var(--t-2);
    align-items: center;
    width: var(--width, 0px);
    opacity: 1;
    border: 0.5px solid transparent;
    transition:
      background-color 90ms ease-out,
      width 190ms cubic-bezier(0.165, 0.84, 0.44, 1),
      opacity 150ms ease-out;
    app-region: no-drag;
    box-sizing: border-box;
    contain: layout style;

    @starting-style {
      width: calc(var(--width, 0px) * 0.5);
      opacity: 0.66;
    }

    &.no-transition {
      transition:
        background-color 90ms ease-out,
        opacity 150ms ease-out;
    }

    &.dragging {
      opacity: 0.5;
      --drag-scale: 0.95;
      z-index: 1000;
    }

    &.active {
      border: 0.5px solid light-dark(#fff, rgba(94, 90, 83, 0.6));
      border: 0.5px solid light-dark(color(display-p3 1 1 1), rgba(92, 88, 81, 0.6));
      background: radial-gradient(
        290.88% 100% at 50% 0%,
        light-dark(rgba(253, 250, 244, 0.96), rgba(45, 41, 35, 0.92)) 0%,
        light-dark(rgba(253, 250, 244, 0.93), rgba(29, 25, 20, 0.88)) 100%
      );
      background: radial-gradient(
        290.88% 100% at 50% 0%,
        light-dark(rgba(253, 250, 244, 0.96), rgba(45, 41, 35, 0.92)) 0%,
        light-dark(rgba(253, 250, 244, 0.93), rgba(29, 25, 20, 0.88)) 100%
      );
      box-shadow:
        0 -0.5px 1px 0 light-dark(rgba(73, 130, 165, 0.15), rgba(156, 213, 241, 0.22)) inset,
        0 1px 1px 0 light-dark(#fff, rgba(94, 90, 83, 0.3)) inset,
        0 12px 5px 0 light-dark(#4c4842, rgba(27, 23, 18, 0)),
        0 7px 4px 0 light-dark(rgba(76, 72, 66, 0.01), rgba(27, 23, 18, 0.02)),
        0 3px 3px 0 light-dark(rgba(76, 72, 66, 0.02), rgba(27, 23, 18, 0.04)),
        0 1px 2px 0 light-dark(rgba(76, 72, 66, 0.02), rgba(27, 23, 18, 0.04)),
        0 1px 1px 0 light-dark(#1b1712, rgba(27, 23, 18, 0)),
        0 1px 1px 0 light-dark(rgba(27, 23, 18, 0.01), rgba(27, 23, 18, 0.02)),
        0 1px 1px 0 light-dark(rgba(27, 23, 18, 0.05), rgba(27, 23, 18, 0.08)),
        0 0 1px 0 light-dark(rgba(27, 23, 18, 0.09), rgba(27, 23, 18, 0.12));
      box-shadow:
        0 -0.5px 1px 0 light-dark(rgba(73, 130, 165, 0.15), rgba(141, 204, 238, 0.22)) inset,
        0 1px 1px 0 light-dark(color(display-p3 1 1 1), rgba(92, 88, 81, 0.3)) inset,
        0 12px 5px 0 light-dark(rgba(76, 72, 66, 0), rgba(27, 23, 18, 0)),
        0 7px 4px 0 light-dark(rgba(76, 72, 66, 0.01), rgba(27, 23, 18, 0.02)),
        0 3px 3px 0 light-dark(rgba(76, 72, 66, 0.02), rgba(27, 23, 18, 0.04)),
        0 1px 2px 0 light-dark(rgba(76, 72, 66, 0.02), rgba(27, 23, 18, 0.04)),
        0 1px 1px 0 light-dark(rgba(27, 23, 18, 0), rgba(27, 23, 18, 0)),
        0 1px 1px 0 light-dark(rgba(27, 23, 18, 0.01), rgba(27, 23, 18, 0.02)),
        0 1px 1px 0 light-dark(rgba(27, 23, 18, 0.05), rgba(27, 23, 18, 0.08)),
        0 0 1px 0 light-dark(rgba(27, 23, 18, 0.09), rgba(27, 23, 18, 0.12));
      .tab-title {
        color: light-dark(var(--on-surface-accent), var(--on-surface-accent-dark));
      }
      color: light-dark(var(--on-surface-accent), var(--on-surface-accent-dark));
    }

    &.squished {
      width: fit-content;
    }

    &.squished:not(.active) {
      padding: 0.25rem 0;
      width: auto;
      flex-grow: 1;
      min-width: 4px;
      overflow: visible;
      &:hover {
        background: none;
        box-shadow: none;
        &:after {
          content: '';
          position: absolute;
          top: 0;
          left: -25%;
          width: 150%;
          height: 100%;
          background: light-dark(rgba(255, 255, 255, 0.6), rgba(45, 41, 35, 0.45));
          border-radius: 8px;
          outline: 0.5px solid light-dark(rgba(255, 255, 255, 0.6), rgba(94, 90, 83, 0.5));
          z-index: 1;
        }
      }
      .tab-icon {
        position: absolute;
        left: 50%;
        width: 16px;
        height: 16px;
        max-width: 16px;
        max-height: 16px;
        overflow: visible;
        transform: translateX(-50%);
        z-index: 2;
      }
    }

    &:hover,
    &.state-visible {
      .tab-title {
        -webkit-mask-image: linear-gradient(
          to right,
          light-dark(#1b1712, #fff) calc(100% - 2.5rem),
          transparent calc(100% - 1.25rem)
        );
      }
    }

    &:hover:not(.active),
    &:global([data-context-menu-anchor]) {
      background: light-dark(rgba(255, 255, 255, 0.6), rgba(45, 41, 35, 0.45));
      box-shadow:
        inset 0 0 0 0.75px light-dark(rgba(255, 255, 255, 0.1), rgba(94, 90, 83, 0.2)),
        inset 0 0.5px 0 1px light-dark(rgba(255, 255, 255, 0.2), rgba(94, 90, 83, 0.15)),
        inset 0 -0.75px 0 1px light-dark(rgba(27, 23, 18, 0.01), rgba(27, 23, 18, 0.12));
      transition: none;
    }

    &.collapsed {
      justify-content: center;

      .tab-icon {
        margin: 0;
      }
    }

    // Pinned tab styles
    &.pinned {
      min-width: 40px;
      max-width: 40px;
      width: 40px !important;
      padding: 0.5rem 0.375rem;
      justify-content: center;

      .tab-icon {
        margin: 0;
      }
    }

    /* Reveal close button on hover — but not in collapsed state or pinned state */
    &:hover:not(.collapsed):not(.pinned) .close-button {
      opacity: 1;
      pointer-events: auto;
    }
  }

  .tab-icon {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .tab-title {
    text-overflow: ellipsis;
    overflow: hidden;
    white-space: nowrap;
    flex: 1;
    min-width: 0;
    -webkit-font-smoothing: subpixel-antialiased;
    text-rendering: optimizeLegibility;
    color: light-dark(var(--on-app-background), var(--on-app-background-dark));
  }

  .pip-chip,
  .split-chip {
    flex-shrink: 0;
    font-size: 10px;
    font-weight: 700;
    line-height: 1.3;
    padding: 1px 5px;
    border-radius: 999px;
    background: light-dark(rgba(201, 133, 62, 0.16), rgba(201, 133, 62, 0.28));
    color: light-dark(#8b4f12, #f4c892);
  }

  .audio-button {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: light-dark(var(--on-surface-muted), var(--on-surface-muted-dark));
    cursor: pointer;
    margin-right: 1rem;
    transition:
      background-color 120ms ease,
      color 120ms ease;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.12));
      color: light-dark(var(--on-app-background), var(--on-app-background-dark));
    }

    &.muted {
      color: light-dark(#b45309, #f59e0b);
    }
  }

  .close-button {
    position: absolute;
    right: 0.55rem;

    flex-shrink: 0;
    background: none;
    display: flex;
    align-items: center;
    justify-content: center;
    border: none;
    width: 16px;
    height: 16px;
    opacity: 0;
    pointer-events: none;
    transition: opacity 120ms ease;
    color: light-dark(var(--on-surface-muted), var(--on-surface-muted-dark));

    &:hover {
      color: light-dark(var(--accent), var(--accent-dark));
      opacity: 1;
    }
  }

  .state-indicator {
    position: absolute;
    right: 0.55rem;

    flex-shrink: 0;
    background: none;
    display: flex;
    align-items: center;
    justify-content: center;
    border: none;
    width: 16px;
    height: 16px;
    pointer-events: none;

    &.success {
      color: light-dark(var(--accent), var(--accent-dark));
    }
  }
</style>
