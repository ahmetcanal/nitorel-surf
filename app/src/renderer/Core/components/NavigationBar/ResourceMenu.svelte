<script lang="ts">
  import { fromStore, writable } from 'svelte/store'
  import { Icon } from '@deta/icons'
  import { useBrowser } from '@deta/services/browser'
  import { isNitoPanelUrl } from '../../stores/nitoPanel'
  import { useConfig } from '@deta/services'
  import {
    forcedDarkForUrl,
    siteAppearanceOrigin,
    sanitizeForcedDarkOverrides,
    setForcedDarkOverride
  } from '@deta/types'
  import { useNotebookManager } from '@deta/services/notebooks'
  import { useResourceManager, type Resource } from '@deta/services/resources'
  import { useTabs, type TabItem } from '@deta/services/tabs'
  import { constructBreadcrumbs } from './breadcrumbs'
  import { isWebResourceType, ResourceTypes, ViewType, type Option } from '@deta/types'
  import { closeContextMenu, CONTEXT_MENU_KEY, openContextMenu, type CtxItem } from '@deta/ui'
  import { conditionalArrayItem, copyToClipboard, isMac, useLogScope } from '@deta/utils'
  import { formatMarkdownLink } from './addressAutocomplete'
  import type { WebContentsView } from '@deta/services/views'

  let {
    resource,
    tab,
    view
  }: { resource?: Resource; tab: Option<TabItem>; view: WebContentsView } = $props()

  const log = useLogScope('NoteMenu')
  const browser = useBrowser()
  const tabsService = useTabs()
  const resourceManager = useResourceManager()
  const notebookManager = useNotebookManager()
  const activeLocation = $derived(view.url ?? writable(''))
  const viewType = $derived(view.type)
  const contextMenuKey = fromStore(CONTEXT_MENU_KEY)
  const pageActionsOpen = $derived(contextMenuKey.current === '_note-actions')
  const appearanceSettings = useConfig().settings
  const appearanceOrigin = $derived(siteAppearanceOrigin($activeLocation))
  const globalForcedDark = $derived($appearanceSettings?.force_dark_enabled === true)
  const darkOverrides = $derived(sanitizeForcedDarkOverrides($appearanceSettings?.force_dark_sites))
  const siteForcedDark = $derived(
    forcedDarkForUrl($activeLocation, globalForcedDark, darkOverrides)
  )
  const hasSiteOverride = $derived(appearanceOrigin !== null && appearanceOrigin in darkOverrides)

  function changeSiteAppearance(value: boolean | null) {
    if (!appearanceOrigin) return
    void window.api.updateUserConfigSettings({
      force_dark_sites: setForcedDarkOverride(darkOverrides, appearanceOrigin, value)
    })
  }

  const activeHistory = $derived(view.navigationHistory)
  const activeHistoryIndex = $derived(view.navigationHistoryIndex)

  // TODO: is there a better way to get breadcrumbs??
  let breadcrumbs = $state([])
  $effect(
    async () =>
      (breadcrumbs = await constructBreadcrumbs(
        notebookManager,
        [...$activeHistory, { title: 'active', url: $activeLocation }],
        $activeHistoryIndex,
        view
      ))
  )

  const onDeleteResource = async () => {
    // TODO: we need to make dialogs overlay everything and communicate
    //const { closeType: confirmed } = await openDialog({
    //  title: `Delete <i>${truncate(resource.metadata.name, 26)}</i>`,
    //  message: `This can't be undone.`,
    //  actions: [
    //    { title: 'Cancel', type: 'reset' },
    //    { title: 'Delete', type: 'submit', kind: 'danger' }
    //  ]
    //})
    //if (!confirmed) return
    log.debug('current breadcrumbs', breadcrumbs)
    try {
      // TODO: don't know yet why the current note is not part of the breadcrumb?
      let breadcrumbIndex = breadcrumbs.length - 1
      const targetBreadcrumb = breadcrumbs[breadcrumbIndex]
      await resourceManager.deleteResource(resource.id)

      log.debug('targetBreadcrumb', targetBreadcrumb)
      if (targetBreadcrumb) {
        view.webContents.loadURL(targetBreadcrumb.url)
      } else {
        view.webContents.loadURL('surf://surf/notebook')
      }
    } catch (err) {
      log.error('Failed to delete resource', err)
    }
  }

  const handleOpenAsFile = () => {
    // @ts-ignore
    window.api.openResourceLocally(resource.id)
  }

  const handleExport = () => {
    // @ts-ignore
    window.api.exportResource(resource.id)
  }

  const handleOpenResource = (offline: boolean) => {
    browser.openResource(resource.id, { offline, target: tab ? 'active_tab' : 'sidebar' })
  }

  const CTX_MENU_ITEMS: CtxItem[] = $derived([
    ...conditionalArrayItem<CtxItem>(
      tab !== undefined || !isNitoPanelUrl($activeLocation),
      tab !== undefined
        ? {
            type: 'action',
            text: 'Kenar Çubuğunda Aç',
            icon: 'sidebar.right',
            action: () => browser.moveTabToSidebar(tab)
          }
        : {
            type: 'action',
            text: 'Sekme Olarak Aç',
            icon: 'arrow.up.right',
            action: () => {
              if (!isNitoPanelUrl($activeLocation)) browser.moveSidebarViewToTab()
            }
          }
    ),

    {
      type: 'action',
      text: 'Adresi Kopyala',
      icon: 'copy',
      action: () => (tab ? tab.copyURL() : view.copyURL())
    },

    ...conditionalArrayItem<CtxItem>(/^https?:\/\//i.test($activeLocation || ''), [
      {
        type: 'action',
        text: 'Markdown Bağlantısı Kopyala',
        icon: 'link',
        action: () => {
          const md = formatMarkdownLink(view.titleValue || '', $activeLocation)
          if (md) void copyToClipboard(md)
        }
      },
      {
        type: 'action',
        text: 'Sayfayı Markdown Kopyala',
        icon: 'file',
        action: () => void window.api.copyPageAsMarkdown?.()
      }
    ]),

    { type: 'separator' },
    {
      type: 'action',
      text: globalForcedDark
        ? 'Tüm Sitelerde Zorla Koyu: Açık'
        : 'Tüm Sitelerde Zorla Koyu: Kapalı',
      action: () =>
        void window.api.updateUserConfigSettings({ force_dark_enabled: !globalForcedDark })
    },
    ...conditionalArrayItem<CtxItem>(!!appearanceOrigin, {
      type: 'action',
      text: siteForcedDark ? 'Bu Sitede Zorla Koyu Modu Kapat' : 'Bu Sitede Zorla Koyu Modu Aç',
      action: () => changeSiteAppearance(!siteForcedDark)
    }),
    ...conditionalArrayItem<CtxItem>(hasSiteOverride, {
      type: 'action',
      text: 'Bu Site İçin Genel Ayarı Kullan',
      action: () => changeSiteAppearance(null)
    }),

    { type: 'separator' },
    {
      type: 'action',
      text: 'Yeni Pencere (Ctrl+N)',
      icon: 'add',
      action: () => void window.api?.openNormalWindow?.()
    },
    ...conditionalArrayItem<CtxItem>(tabsService.recentlyClosedTabsValue.length > 0, {
      type: 'sub-menu',
      text: `Son Kapatılan Sekmeler (${Math.min(10, tabsService.recentlyClosedTabsValue.length)})`,
      icon: 'history',
      items: tabsService.recentlyClosedTabsValue.slice(0, 10).map((closed, idx) => ({
        type: 'action',
        text: (closed.title || closed.url || 'Sekme').slice(0, 48),
        action: () => void tabsService.reopenClosedTabAt(idx)
      }))
    }),

    ...conditionalArrayItem<CtxItem>(!tab, [
      { type: 'separator' },
      {
        type: 'action',
        text: 'Sayfayı Yenile',
        icon: 'reload',
        action: () => view.webContents.reload()
      },
      {
        type: 'action',
        text: 'Geri Git',
        icon: 'arrow.left',
        action: () => view.webContents.goBack()
      },
      {
        type: 'action',
        text: 'İleri Git',
        icon: 'arrow.right',
        action: () => view.webContents.goForward()
      }
    ]),

    ...conditionalArrayItem<CtxItem>(!!resource, { type: 'separator' }),

    ...conditionalArrayItem<CtxItem>(resource && isWebResourceType(resource.type), [
      $viewType === ViewType.Resource
        ? {
            type: 'action',
            text: 'Canlı Sürümü Görüntüle',
            icon: 'world',
            action: () => handleOpenResource(false)
          }
        : {
            type: 'action',
            text: 'Çevrimdışı Sürümü Görüntüle',
            icon: 'save',
            action: () => handleOpenResource(true)
          }
    ]),

    ...conditionalArrayItem<CtxItem>(!!resource, {
      type: 'action',
      text: isMac() ? 'Finder’da Göster' : 'Dosya Yöneticisinde Göster',
      icon: 'folder.open',
      action: () => handleOpenAsFile()
    }),

    ...conditionalArrayItem<CtxItem>(resource?.type === ResourceTypes.DOCUMENT_SPACE_NOTE, {
      type: 'action',
      text: 'Markdown Olarak Dışa Aktar',
      icon: 'save',
      action: () => handleExport()
    }),

    ...conditionalArrayItem<CtxItem>(!!resource, [
      {
        type: 'action',
        kind: 'danger',
        text: 'Nitorel Surf’ten Sil',
        icon: 'trash',
        action: onDeleteResource
      }
    ])
  ])
</script>

<button
  type="button"
  class="page-actions-trigger ignore-click-outside"
  class:active={pageActionsOpen}
  aria-label="Sayfa işlemleri"
  aria-haspopup="menu"
  aria-expanded={pageActionsOpen}
  title="Sayfa işlemleri"
  onclick={(event) => {
    if (pageActionsOpen) {
      closeContextMenu()
      return
    }
    const trigger = event.currentTarget
    const rect = trigger.getBoundingClientRect()
    void openContextMenu({
      key: '_note-actions',
      useOverlay: true,
      x: rect.right - 280,
      y: rect.bottom + 4,
      targetEl: trigger,
      items: CTX_MENU_ITEMS
    }).catch((error) => {
      closeContextMenu()
      log.error('Page actions menu failed', error)
    })
  }}
>
  <Icon name="dots.vertical" size="1.085em" />
</button>

<style lang="scss">
  .page-actions-trigger {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: inherit;
    cursor: pointer;
    app-region: no-drag;
    flex-shrink: 0;

    &:hover,
    &.active {
      background: light-dark(#0000000d, #ffffff14);
    }
  }
</style>
