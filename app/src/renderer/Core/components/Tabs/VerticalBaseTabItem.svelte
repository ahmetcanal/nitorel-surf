<script lang="ts">
  import {
    useTabs,
    TabItem,
    extractTabSleepHost,
    isHostInSleepAllowlist,
    toggleTabSleepAllowlist
  } from '@deta/services/tabs'
  import { useConfig } from '@deta/services'
  import { copyToClipboard } from '@deta/utils'
  import { formatMarkdownLink } from '../NavigationBar/addressAutocomplete'
  import { Favicon, type CtxItem, contextMenu } from '@deta/ui'
  import { Icon } from '@deta/icons'
  import { HTMLDragItem, DragData } from '@deta/dragcula'
  import { DragTypeNames } from '@deta/types'
  import { getCleanHostname } from '@deta/utils'
  import { useBrowser } from '@deta/services/browser'
  import { spawnBoxSmoke } from '@deta/ui/src/lib/components/Effects/index'
  import { ViewType } from '@deta/services/views'
  import { endSplitDrag, startSplitDrag } from '../../stores/splitDrag'
  import {
    splitViewStore,
    findSplitGroupForTab,
    removeSplitTab,
    dissolveSplitGroup
  } from '../../stores/splitView'
  import { pipViewIdStore } from '../../stores/pip'
  import { fromStore, get } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { workspacesStore, isTabInActiveWorkspace } from '../../stores/workspaces'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

  let {
    tab,
    active,
    height,
    showCloseButton = true,
    showTitle = true,
    showPinIndicator = false,
    isResizing = false
  }: {
    tab: TabItem
    active: boolean
    height?: number
    showCloseButton?: boolean
    showTitle?: boolean
    showPinIndicator?: boolean
    isResizing?: boolean
  } = $props()

  const tabsService = useTabs()
  const browser = useBrowser()

  const title = tab.view.title
  const url = tab.view.url
  const faviconURL = tab.view.faviconURL
  const type = tab.view.type
  const isMediaPlaying = tab.view.isMediaPlaying
  const isAudioMuted = tab.view.isAudioMuted
  const stateIndicator = $derived(tab?.stateIndicator)

  const hostname = $derived(getCleanHostname($url))
  const displayTitle = $derived(tab.customTitle || $title || hostname || L('Yeni Sekme', 'New Tab'))
  const tabTooltip = $derived(
    tab.sleeping
      ? L(
          `${displayTitle} — Uyuyor (tıklayınca uyanır)`,
          `${displayTitle} — Sleeping (click to wake)`
        )
      : displayTitle
  )
  const pipViewId = fromStore(pipViewIdStore)
  const splitView = fromStore(splitViewStore)
  const canSleepNow = $derived(!active && tabsService.canManuallySleep(tab.id))
  const showAudioButton = $derived($isMediaPlaying || $isAudioMuted)
  const isInPip = $derived(pipViewId.current === tab.view.id)
  const tabSplitGroup = $derived(findSplitGroupForTab(splitView.current, tab.id))

  function handleToggleMute(event: MouseEvent) {
    event.stopPropagation()
    void tab.view.toggleAudioMuted()
  }

  function closeTab(userAction = false) {
    tabsService.delete(tab.id, userAction)
  }

  function handleClick() {
    tabsService.setActiveTab(tab.id, true)
  }

  function handleClose(event: MouseEvent) {
    event.stopPropagation()

    const rect = document.getElementById(`tab-${tab.id}`)?.getBoundingClientRect()
    if (rect) {
      spawnBoxSmoke(rect, {
        densityN: 30,
        size: 13,
        cloudPointN: 7
      })
    }

    tabsService.delete(tab.id, true, false)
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
    startSplitDrag({ tabId: tab.id, title: displayTitle })
  }

  function handleDragEnd() {
    endSplitDrag()
  }

  function duplicateTab() {
    const currentUrl = tab.view.urlValue || 'surf://surf/notebook'
    void tabsService.create(currentUrl, { active: true, activate: true })
  }

  function closeOtherTabs() {
    const wsState = get(workspacesStore)
    const others = tabsService.tabs.filter(
      (t) => t.id !== tab.id && !t.pinned && isTabInActiveWorkspace(wsState, t.id, false)
    )
    for (const other of others) {
      tabsService.delete(other.id, true)
    }
  }

  function closeTabsBelow() {
    const idx = tabsService.tabs.findIndex((t) => t.id === tab.id)
    if (idx === -1) return
    const wsState = get(workspacesStore)
    const below = tabsService.tabs
      .slice(idx + 1)
      .filter((t) => !t.pinned && isTabInActiveWorkspace(wsState, t.id, false))
    for (const other of below) {
      tabsService.delete(other.id, true)
    }
  }

  const items = $derived.by<CtxItem[]>(() => {
    const list: CtxItem[] = [
      {
        type: 'action',
        icon: 'reload',
        text: L('Sekmeyi Yenile', 'Reload Tab'),
        action: () => {
          if (tab.sleeping) {
            void tabsService.setActiveTab(tab.id, true)
          } else {
            tab.view.webContents?.reload()
          }
        }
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
          const md = formatMarkdownLink(displayTitle, tab.view.urlValue || '')
          if (md) void copyToClipboard(md)
        }
      },
      {
        type: 'action',
        icon: 'add',
        text: L('Yeni Pencerede Aç', 'Open in New Window'),
        action: () => void window.api?.openNormalWindow?.(tab.view.urlValue || undefined)
      },
      {
        type: 'action',
        icon: 'sidebar.right',
        text: L('Kenar Çubuğunda Aç', 'Open in Sidebar'),
        action: () => browser.moveTabToSidebar(tab)
      },
      {
        type: 'action',
        icon: tab.pinned ? 'pinned-off' : 'pin',
        text: tab.pinned ? L('Sabitlemeyi Kaldır', 'Unpin Tab') : L('Sekmeyi Sabitle', 'Pin Tab'),
        action: async () => {
          if (tab.pinned) {
            await tab.unpin()
            const pinnedCount = tabsService.tabs.filter((t) => t.pinned).length
            await tabsService.reorderTab(tab.id, pinnedCount)
          } else {
            await tab.pin()
            const pinnedCount = tabsService.tabs.filter((t) => t.pinned).length
            await tabsService.reorderTab(tab.id, Math.max(0, pinnedCount - 1))
          }
        }
      }
    ]

    if (canSleepNow) {
      list.push({
        type: 'action',
        icon: 'moon',
        text: L('Sekmeyi Uyut', 'Put Tab to Sleep'),
        action: () => tabsService.sleepTab(tab.id, { manual: true })
      })
    }

    const sleepHost = extractTabSleepHost($url)
    if (sleepHost && $type === ViewType.Page) {
      const currentAllowlist = get(useConfig().settings)?.tab_sleep_allowlist
      const exempt = isHostInSleepAllowlist($url, currentAllowlist)
      list.push({
        type: 'action',
        icon: 'moon',
        text: exempt
          ? L('Bu Site Uyutulabilsin', 'Allow This Site to Sleep')
          : L('Bu Siteyi Hiç Uyutma', 'Never Sleep This Site'),
        action: () => {
          const { list: nextList } = toggleTabSleepAllowlist(currentAllowlist, sleepHost)
          void window.api?.updateUserConfigSettings?.({ tab_sleep_allowlist: nextList })
        }
      })
    }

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
        action: () => {
          void window.api.togglePictureInPicture({ viewId: tab.view.id })
        }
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
        text: L('Alttaki Sekmeleri Kapat', 'Close Tabs Below'),
        action: () => closeTabsBelow()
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
  class="vertical-tab-item"
  class:active
  class:pinned={tab.pinned}
  class:sleeping={tab.sleeping}
  class:state-visible={stateIndicator !== 'none'}
  class:no-transition={isResizing}
  style:--height={`${height ?? '36'}px`}
  style:--tab-id={`tab-${tab.id}`}
  title={tabTooltip}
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
      <Favicon url={$faviconURL || $url} title={displayTitle} />
    {/if}
  </div>

  {#if showTitle}
    <div class="tab-content">
      <span class="tab-title typo-tab-title">{displayTitle}</span>

      {#if isInPip}
        <button
          type="button"
          class="pip-badge-btn"
          title={L(
            'Küçük Pencerede (PiP) açık — öne getirmek için tıkla',
            'Open in Picture-in-Picture (PiP) — click to focus'
          )}
          aria-label={L('PiP penceresini öne getir', 'Focus PiP window')}
          onclick={(e) => {
            e.stopPropagation()
            void window.api.togglePictureInPicture({ viewId: tab.view.id, action: 'focus' })
          }}
        >
          PiP
        </button>
      {/if}

      {#if showAudioButton}
        <button
          type="button"
          class="audio-button"
          class:muted={$isAudioMuted}
          data-tab-audio-toggle={tab.id}
          title={$isAudioMuted
            ? L('Sekmenin sesini aç', 'Unmute tab')
            : L('Sekmeyi sessize al', 'Mute tab')}
          aria-label={$isAudioMuted
            ? L(`${displayTitle} sekmesinin sesini aç`, `Unmute ${displayTitle} tab`)
            : L(`${displayTitle} sekmesini sessize al`, `Mute ${displayTitle} tab`)}
          onclick={handleToggleMute}
        >
          <Icon name={$isAudioMuted ? 'mute' : 'unmute'} size="13px" />
        </button>
      {/if}

      {#if showPinIndicator && tab.pinned}
        <div class="pin-indicator">
          <Icon name="pin" />
        </div>
      {/if}

      {#if stateIndicator === 'success'}
        <div class="state-indicator success">
          <Icon name="check" />
        </div>
      {:else if showCloseButton}
        <button
          type="button"
          class="close-button"
          title={L('Sekmeyi kapat', 'Close tab')}
          aria-label={L(`${displayTitle} sekmesini kapat`, `Close ${displayTitle} tab`)}
          onclick={handleClose}
        >
          ×
        </button>
      {/if}
    </div>
  {/if}
</div>

<style lang="scss">
  .vertical-tab-item {
    position: relative;
    padding: 0 8px 0 10px;
    border-radius: 10px;
    user-select: none;
    overflow: hidden;
    display: flex;
    align-items: center;
    gap: 9px;
    height: var(--height, 36px);
    min-height: 34px;
    width: var(--drag-width, 100%);
    opacity: 1;
    border: 1px solid transparent;
    cursor: pointer;
    transition:
      background-color 100ms ease-out,
      border-color 120ms ease-out,
      box-shadow 120ms ease-out,
      height 180ms cubic-bezier(0.165, 0.84, 0.44, 1),
      opacity 150ms ease-out;
    app-region: no-drag;
    box-sizing: border-box;
    contain: layout style;

    @starting-style {
      height: calc(var(--height, 36px) * 0.5);
      opacity: 0.66;
    }

    &.no-transition {
      transition:
        background-color 90ms ease-out,
        opacity 150ms ease-out;
    }

    &.dragging {
      opacity: 0.5;
      --drag-scale: 0.96;
      z-index: 1000;
    }

    &.sleeping:not(.active) {
      .tab-icon {
        opacity: 0.55;
        filter: grayscale(40%);
      }

      .tab-title {
        opacity: 0.65;
      }
    }

    &.active {
      border-color: light-dark(rgba(224, 122, 63, 0.52), rgba(240, 149, 89, 0.52));
      background: light-dark(#fffdf9, rgba(52, 47, 40, 0.94));
      box-shadow:
        0 2px 8px light-dark(rgba(224, 122, 63, 0.12), rgba(0, 0, 0, 0.35)),
        0 1px 2px light-dark(rgba(27, 23, 18, 0.06), rgba(0, 0, 0, 0.25));

      .tab-title {
        color: light-dark(#1b1712, #ffffff);
        font-weight: 600;
      }

      .close-button {
        opacity: 0.72;
      }
    }

    &:hover:not(.active),
    &:global([data-context-menu-anchor]) {
      background: light-dark(rgba(255, 253, 248, 0.62), rgba(45, 41, 35, 0.52));
      border-color: light-dark(rgba(27, 23, 18, 0.07), rgba(239, 228, 207, 0.08));
      transition: none;
    }

    &:hover .close-button,
    &:focus-within .close-button {
      opacity: 1;
      pointer-events: auto;
    }
  }

  .tab-icon {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
  }

  .tab-content {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-width: 0;
    gap: 6px;
  }

  .tab-title {
    text-overflow: ellipsis;
    overflow: hidden;
    white-space: nowrap;
    flex: 1;
    min-width: 0;
    -webkit-font-smoothing: subpixel-antialiased;
    text-rendering: optimizeLegibility;
    color: light-dark(#2b261f, #e7dfd3);
    font-size: 13.5px;
    font-weight: 480;
    line-height: 1.3;
  }

  .pip-badge-btn {
    flex-shrink: 0;
    border: 1px solid light-dark(rgba(201, 133, 62, 0.42), rgba(240, 149, 89, 0.45));
    border-radius: 999px;
    padding: 1px 6px;
    background: light-dark(rgba(201, 133, 62, 0.16), rgba(201, 133, 62, 0.28));
    color: light-dark(#8b4f12, #f4c892);
    font: inherit;
    font-size: 10px;
    font-weight: 700;
    line-height: 1.4;
    cursor: pointer;

    &:hover {
      filter: brightness(1.08);
    }
  }

  .audio-button {
    flex-shrink: 0;
    width: 22px;
    height: 22px;
    border: none;
    border-radius: 6px;
    background: transparent;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    color: light-dark(#e07a3f, #f09559);
    transition:
      background-color 110ms ease,
      color 110ms ease;

    &.muted {
      color: light-dark(#8e8476, #9d9486);
    }

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.09), rgba(255, 255, 255, 0.12));
      color: light-dark(#1b1712, #ffffff);
    }
  }

  .close-button {
    flex-shrink: 0;
    width: 22px;
    height: 22px;
    border: none;
    border-radius: 6px;
    background: transparent;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 15px;
    line-height: 1;
    cursor: pointer;
    opacity: 0;
    pointer-events: auto;
    transition:
      opacity 110ms ease,
      background-color 110ms ease,
      color 110ms ease;
    color: light-dark(#766d60, #9d9486);

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.09), rgba(255, 255, 255, 0.12));
      color: light-dark(#1b1712, #ffffff);
      opacity: 1;
    }
  }

  .state-indicator {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    pointer-events: none;

    &.success {
      color: light-dark(#2a7d4f, #7ad9a4);
    }
  }

  .pin-indicator {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 12px;
    height: 12px;
    color: light-dark(var(--accent), var(--accent-dark));
    opacity: 0.7;
  }
</style>
