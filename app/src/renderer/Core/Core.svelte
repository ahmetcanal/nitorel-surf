<script lang="ts">
  import { onMount, onDestroy, tick } from 'svelte'

  import { useLogScope, setLogLevel } from '@deta/utils/io'
  import { ViewLocation, ViewType, type Fn } from '@deta/types'

  import { ShortcutActions } from '@deta/services/shortcuts'
  import { initServices } from '@deta/services/helpers'
  import { handlePreloadEvents } from './handlers/preloadEvents'

  import WebContentsView from './components/WebContentsView.svelte'
  import TabsListWrapper from './components/Tabs/TabsListWrapper.svelte'
  import {
    tabOrientation,
    toggleTabOrientation,
    TabOrientation,
    initializeTabOrientation
  } from '@deta/services/tabs'
  import NavigationBar from './components/NavigationBar/NavigationBar.svelte'
  import FindInPageBar from './components/NavigationBar/FindInPageBar.svelte'
  import HistoryModal from './components/NavigationBar/HistoryModal.svelte'
  import DownloadsModal from './components/NavigationBar/DownloadsModal.svelte'
  import TabSearchModal from './components/NavigationBar/TabSearchModal.svelte'
  import ScreenshotModal from './components/NavigationBar/ScreenshotModal.svelte'
  import ShortcutsModal from './components/NavigationBar/ShortcutsModal.svelte'
  import ReadingListModal from './components/NavigationBar/ReadingListModal.svelte'
  import GlanceModal from './components/NavigationBar/GlanceModal.svelte'
  import type { PaletteCommand } from './components/NavigationBar/commandPalette'
  import AppSidebar from './components/Layout/AppSidebar.svelte'
  import { compactModeStore, toggleCompactMode } from './stores/compactMode'
  import {
    workspacesStore,
    WORKSPACE_COLORS,
    setActiveWorkspace,
    setActiveWorkspaceByIndex,
    createNewWorkspace,
    assignTabToWorkspace,
    recordWorkspaceActiveTab,
    pruneWorkspacesClosedTabs,
    getTabWorkspaceId
  } from './stores/workspaces'
  import {
    splitViewStore,
    openSplitWithTab,
    closeSplitView,
    setSplitRatio,
    reconcileSplitView,
    DEFAULT_SPLIT_RATIO
  } from './stores/splitView'
  import { isLinux, isMac, isWindows, ResourceTag, useDebounce, wait } from '@deta/utils'
  import { Button, prepareContextMenu } from '@deta/ui'
  import { debugMode } from './stores/debug'
  import AltWindowControls from './components/AltWindowControls.svelte'
  import { Icon } from '@deta/icons'
  import { checkAndCreateDemoItems } from '@deta/services'
  import { NitorelSync } from './nitorel/nitorelSync.svelte'
  import NitorelAccountButton from './nitorel/NitorelAccountButton.svelte'
  import { SelectionCaptureController } from './handlers/selectionCaptureController'

  const log = useLogScope('Core')

  const {
    config,
    viewManager,
    tabsService,
    keyboardManager,
    shortcutsManager,
    browser,
    resourceManager,
    notebookManager,
    ai
  } = initServices()

  // One Nitorel account for the browser and Surf's notes (see nitorel/nitorelSync.svelte.ts).
  const nitorelSync = new NitorelSync(resourceManager, notebookManager)
  const selectionCapture = new SelectionCaptureController(tabsService)
  onMount(() => {
    nitorelSync.start()
    const stopSelectionCapture = selectionCapture.start()
    const onFocus = () => nitorelSync.refreshAccount()
    window.addEventListener('focus', onFocus)
    return () => {
      window.removeEventListener('focus', onFocus)
      stopSelectionCapture()
      nitorelSync.stop()
    }
  })

  const activeTabView = $derived(tabsService.activeTab?.view)

  let prevActiveTabId: string | null = null
  $effect(() => {
    const currentTab = tabsService.activeTab
    const nextId = currentTab?.id ?? null
    if (prevActiveTabId && prevActiveTabId !== nextId && config.settingsValue?.auto_toggle_pip) {
      const prevTab = tabsService.tabs.find((t) => t.id === prevActiveTabId)
      if (prevTab?.view?.isMediaPlayingValue) {
        void prevTab.view.webContents?.executeJavaScript(
          `(() => { const v = Array.from(document.querySelectorAll('video')).find((x) => !x.paused && !x.ended && x.readyState >= 2 && !x.disablePictureInPicture); if (v && !document.pictureInPictureElement) v.requestPictureInPicture().catch(() => {}); })()`,
          true
        )
      }
    }
    prevActiveTabId = nextId
  })

  let unsubs: Fn[] = []
  let activeTabNavigationBar: NavigationBar | undefined
  let findInPageBar: FindInPageBar | undefined
  let findInPageOpen = $state(false)
  let historyModalOpen = $state(false)
  let downloadsModalOpen = $state(false)
  let tabSearchModalOpen = $state(false)
  let tabSearchInitialQuery = $state('')
  let screenshotModalOpen = $state(false)
  let shortcutsModalOpen = $state(false)
  let readingListModalOpen = $state(false)
  let glanceUrl = $state<string | null>(null)
  let compactSidebarRevealed = $state(false)
  let compactHideTimer: ReturnType<typeof setTimeout> | null = null
  let tabContentsElement: HTMLDivElement | undefined = $state()
  let draggingSplitDivider = $state(false)
  let knownTabIds = new Set<string>()

  const activeWorkspace = $derived(
    $workspacesStore.workspaces.find((w) => w.id === $workspacesStore.activeWorkspaceId) ??
      $workspacesStore.workspaces[0]
  )

  // Horizontal tabs: Compact Mode hides the top tab strip until the pointer reaches the top edge.
  const compactTopBarHidden = $derived(
    $compactModeStore.enabled &&
      $tabOrientation === TabOrientation.Horizontal &&
      !compactSidebarRevealed
  )

  const secondarySplitTab = $derived(
    $splitViewStore.secondaryTabId
      ? (tabsService.tabs.find((t) => t.id === $splitViewStore.secondaryTabId) ?? null)
      : null
  )
  const splitActive = $derived(
    Boolean(
      secondarySplitTab &&
        tabsService.activeTab &&
        secondarySplitTab.id !== tabsService.activeTab.id
    )
  )

  const closeOverlayModals = () => {
    historyModalOpen = false
    downloadsModalOpen = false
    tabSearchModalOpen = false
    screenshotModalOpen = false
    shortcutsModalOpen = false
    readingListModalOpen = false
    glanceUrl = null
  }

  const revealCompactSidebar = () => {
    if (compactHideTimer) {
      clearTimeout(compactHideTimer)
      compactHideTimer = null
    }
    compactSidebarRevealed = true
  }

  const scheduleHideCompactSidebar = () => {
    if (!$compactModeStore.enabled) return
    if (compactHideTimer) clearTimeout(compactHideTimer)
    compactHideTimer = setTimeout(() => {
      compactSidebarRevealed = false
      compactHideTimer = null
    }, 240)
  }

  // Keep workspace tab membership & active-tab memory synchronized
  $effect(() => {
    const currentTabs = tabsService.tabs
    const currentIds = currentTabs.map((t) => t.id)
    for (const tab of currentTabs) {
      if (!knownTabIds.has(tab.id)) {
        knownTabIds.add(tab.id)
        if (!tab.pinned && !$workspacesStore.tabWorkspaceMap[tab.id]) {
          assignTabToWorkspace(tab.id, $workspacesStore.activeWorkspaceId)
        }
      }
    }
    for (const oldId of Array.from(knownTabIds)) {
      if (!currentIds.includes(oldId)) knownTabIds.delete(oldId)
    }
    pruneWorkspacesClosedTabs(currentIds)
    reconcileSplitView(currentIds, tabsService.activeTab?.id ?? null)
  })

  $effect(() => {
    const active = tabsService.activeTab
    if (active && !active.pinned) {
      const state = $workspacesStore
      // Only tabs with an explicit assignment can pull the sidebar to another
      // workspace; a brand-new tab is assigned to the active one first.
      const assigned = state.tabWorkspaceMap[active.id]
      if (assigned && assigned !== state.activeWorkspaceId) {
        setActiveWorkspace(assigned)
      }
      const wsId = getTabWorkspaceId(state, active.id)
      recordWorkspaceActiveTab(wsId, active.id)
    }
  })

  // Keep ViewManager secondary split view synchronized with Split View store
  $effect(() => {
    const targetViewId = splitActive && secondarySplitTab ? secondarySplitTab.view.id : null
    if (viewManager.secondaryViewId !== targetViewId) {
      void viewManager.setSecondaryViewId(targetViewId)
    }
  })

  const switchToWorkspace = (workspaceId: string) => {
    const nextState = setActiveWorkspace(workspaceId)
    const secondary = secondarySplitTab
    if (
      secondary &&
      !secondary.pinned &&
      getTabWorkspaceId(nextState, secondary.id) !== workspaceId
    ) {
      closeSplitView()
    }
    const wsTabs = tabsService.tabs.filter(
      (t) => !t.pinned && getTabWorkspaceId(nextState, t.id) === workspaceId
    )
    const rememberedId = nextState.lastActiveTabByWorkspace[workspaceId]
    const target =
      wsTabs.find((t) => t.id === rememberedId) ??
      wsTabs[0] ??
      tabsService.tabs.find((t) => t.pinned)
    if (target && target.id !== tabsService.activeTab?.id) {
      void tabsService.setActiveTab(target.id, true)
    } else if (wsTabs.length === 0) {
      tabsService.openNewTabPage()
    }
  }

  const switchToWorkspaceByIndex = (index: number) => {
    const target = setActiveWorkspaceByIndex(index)
    if (target) switchToWorkspace(target.id)
  }

  const toggleSplitViewAction = async () => {
    if (splitActive) {
      closeSplitView()
      return
    }
    const active = tabsService.activeTab
    if (!active) return
    const wsId = $workspacesStore.activeWorkspaceId
    const candidate =
      tabsService.tabs.find(
        (t) => t.id !== active.id && !t.pinned && getTabWorkspaceId($workspacesStore, t.id) === wsId
      ) ?? tabsService.tabs.find((t) => t.id !== active.id)
    if (candidate) {
      openSplitWithTab(active.id, candidate.id)
      return
    }
    const created = await tabsService.create('surf://surf/notebook', {
      active: false,
      activate: false
    })
    if (created && created.id !== active.id) {
      openSplitWithTab(active.id, created.id)
    }
  }

  const openUrlInSplitView = async (url: string) => {
    const active = tabsService.activeTab
    if (!active) {
      await tabsService.create(url, { active: true, activate: true })
      return
    }
    const created = await tabsService.create(url, { active: false, activate: false })
    if (created && created.id !== active.id) {
      openSplitWithTab(active.id, created.id)
    }
  }

  const swapSplitTabs = async () => {
    const primary = tabsService.activeTab
    const secondary = secondarySplitTab
    if (!primary || !secondary) return
    openSplitWithTab(secondary.id, primary.id)
    await tabsService.setActiveTab(secondary.id, true)
  }

  const promoteSplitToPrimary = async () => {
    const secondary = secondarySplitTab
    if (!secondary) return
    closeSplitView()
    await tabsService.setActiveTab(secondary.id, true)
  }

  const handleSplitDividerMouseDown = (event: MouseEvent) => {
    if (!tabContentsElement) return
    event.preventDefault()
    event.stopPropagation()
    draggingSplitDivider = true
    document.body.style.userSelect = 'none'
    document.body.style.cursor = 'col-resize'

    const onMove = (moveEvent: MouseEvent) => {
      if (!tabContentsElement) return
      const rect = tabContentsElement.getBoundingClientRect()
      if (rect.width <= 0) return
      const pct = ((moveEvent.clientX - rect.left) / rect.width) * 100
      setSplitRatio(pct)
    }
    const onUp = () => {
      draggingSplitDivider = false
      document.body.style.userSelect = ''
      document.body.style.cursor = ''
      window.removeEventListener('mousemove', onMove, { capture: true })
    }
    window.addEventListener('mousemove', onMove, { capture: true })
    window.addEventListener('mouseup', onUp, { capture: true, once: true })
  }

  const openGlancePreview = (url: string) => {
    if (!/^https?:\/\//i.test(url)) return
    window.api.focusMainRenderer()
    closeOverlayModals()
    glanceUrl = url
  }

  const openFindInPage = () => {
    if (!tabsService.activeTab?.view) return
    closeOverlayModals()
    window.api.focusMainRenderer()
    findInPageOpen = true
    void tick().then(() => {
      void findInPageBar?.focusInput()
    })
  }

  const toggleHistoryModal = () => {
    window.api.focusMainRenderer()
    const next = !historyModalOpen
    closeOverlayModals()
    historyModalOpen = next
  }

  const toggleDownloadsModal = () => {
    window.api.focusMainRenderer()
    const next = !downloadsModalOpen
    closeOverlayModals()
    downloadsModalOpen = next
  }

  const toggleTabSearchModal = (initial = '') => {
    window.api.focusMainRenderer()
    const openingCommands = initial.startsWith('>')
    const next = tabSearchModalOpen && tabSearchInitialQuery === initial ? false : true
    closeOverlayModals()
    tabSearchInitialQuery = openingCommands ? '> ' : ''
    tabSearchModalOpen = next
  }

  const paletteCommands = $derived.by<PaletteCommand[]>(() => {
    const active = tabsService.activeTab
    const activeUrl = active?.view?.urlValue || ''
    const cmds: PaletteCommand[] = [
      {
        id: 'compact-mode',
        title: $compactModeStore.enabled
          ? 'Kompakt / Odak Modunu Kapat'
          : 'Kompakt / Odak Modunu Aç',
        subtitle: 'Sol sekme çubuğunu gizle ve tam okuma alanı aç',
        shortcut: 'Ctrl+Alt+C',
        keywords: ['compact', 'zen', 'odak', 'focus', 'sidebar', 'gizle'],
        category: 'Görünüm',
        run: () => {
          toggleCompactMode()
          compactSidebarRevealed = false
        }
      },
      {
        id: 'split-view',
        title: splitActive ? 'Yan Yana Bölünmüş Görünümü Kapat' : 'Yan Yana Böl (Split View)',
        subtitle: splitActive
          ? 'İkinci bölmeyi kapatıp tek sekme görünümüne dön'
          : 'İki sekmeyi yan yana aç ve boyutunu sürükleyerek ayarla',
        shortcut: 'Ctrl+Alt+V',
        keywords: ['split', 'böl', 'yan yana', 'side by side', 'zen', 'arc'],
        category: 'Görünüm',
        run: () => void toggleSplitViewAction()
      },
      ...(splitActive
        ? [
            {
              id: 'split-swap',
              title: 'Bölünmüş Sekmeleri Takas Et',
              subtitle: 'Sol ve sağ bölmedeki sekmelerin yerini değiştir',
              keywords: ['swap', 'takas', 'split'],
              category: 'Görünüm' as const,
              run: () => void swapSplitTabs()
            }
          ]
        : []),
      {
        id: 'reader-mode',
        title: 'Okuyucu Modunu Aç/Kapat',
        subtitle: 'Sayfayı reklamsız ve temiz okuma görünümüne al',
        shortcut: 'Alt+R',
        keywords: ['reader', 'oku', 'makale', 'defuddle'],
        category: 'Görünüm',
        run: () => void window.api.toggleReaderMode()
      },
      {
        id: 'tab-orientation',
        title: 'Sekme Yönünü Değiştir (Dikey / Yatay)',
        subtitle: 'Sekme çubuğunu sol kenar veya üst çubuk olarak değiştir',
        shortcut: 'Ctrl+O',
        keywords: ['dikey', 'yatay', 'vertical', 'horizontal', 'orientation'],
        category: 'Görünüm',
        run: () => void toggleTabOrientation()
      },
      {
        id: 'nitorel-marks-clip',
        title: "Sayfayı Nitorel Marks'a Kırp (.md)",
        subtitle: 'Aktif sayfayı Obsidian uyumlu Markdown olarak kaydet',
        shortcut: 'Ctrl+Shift+M',
        keywords: ['marks', 'clip', 'markdown', 'kırp', 'pkm'],
        category: 'Nitorel',
        run: () => void window.api.nitorelClip()
      },
      {
        id: 'nitorel-sidebar',
        title: 'Nitorel Yan Panelini Aç/Kapat (Dump / Marks / Day)',
        subtitle: 'Haftalık ajanda, Dump, Marks ve Day sekmeleri',
        shortcut: 'Ctrl+Shift+A',
        keywords: ['nitorel', 'dump', 'marks', 'day', 'ajanda', 'sidebar'],
        category: 'Nitorel',
        run: () => {
          viewManager.setSidebarState({ open: !viewManager.sidebarViewOpen })
        }
      },
      {
        id: 'nitorel-profile',
        title: 'Nitorel Profilini Aç',
        subtitle: 'https://nitorel.com/profil sayfasını yeni sekmede aç',
        shortcut: 'Ctrl+Shift+N',
        keywords: ['profil', 'hesap', 'account', 'nitorel'],
        category: 'Nitorel',
        run: () =>
          void tabsService.create('https://nitorel.com/profil', { active: true, activate: true })
      },
      {
        id: 'glance-current',
        title: 'Aktif Sayfayı Glance ile Önizle',
        subtitle: 'Mevcut web sayfasını yüzen Glance penceresinde aç (veya Alt+Tık)',
        keywords: ['glance', 'peek', 'önizle', 'zen'],
        category: 'Araçlar',
        run: () => {
          if (/^https?:\/\//i.test(activeUrl)) openGlancePreview(activeUrl)
        }
      },
      {
        id: 'new-tab',
        title: 'Yeni Sekme (Araştırma Masası)',
        subtitle: 'Aktif çalışma alanında yeni sekme aç',
        shortcut: 'Ctrl+T',
        keywords: ['yeni', 'tab', 'sekme'],
        category: 'Sekme',
        run: () => tabsService.openNewTabPage()
      },
      {
        id: 'duplicate-tab',
        title: 'Aktif Sekmeyi Çoğalt',
        subtitle: 'Mevcut sekmenin kopyasını aç',
        keywords: ['çoğalt', 'duplicate', 'kopyala'],
        category: 'Sekme',
        run: () => {
          if (activeUrl) void tabsService.create(activeUrl, { active: true, activate: true })
        }
      },
      {
        id: 'pin-tab',
        title: active?.pinned ? 'Sekme Sabitlemesini Kaldır' : 'Aktif Sekmeyi Sabitle',
        subtitle: 'Sabit sekmeler tüm çalışma alanlarında görünür',
        keywords: ['pin', 'sabitle', 'essentials'],
        category: 'Sekme',
        run: async () => {
          if (!active) return
          if (active.pinned) await active.unpin()
          else await active.pin()
        }
      },
      {
        id: 'screenshot',
        title: 'Ekran Görüntüsü Al (Görünür / Tüm Sayfa)',
        subtitle: 'Panoya kopyala veya PNG olarak kaydet',
        shortcut: 'Ctrl+Shift+1',
        keywords: ['screenshot', 'ekran', 'görüntü', 'png'],
        category: 'Araçlar',
        run: () => toggleScreenshotModal()
      },
      {
        id: 'reading-list',
        title: 'Okuma Listesi ve Kalıcı Vurgular',
        subtitle: 'Çevrimdışı makaleler ve sarı vurgular',
        shortcut: 'Ctrl+Shift+B',
        keywords: ['okuma', 'vurgu', 'highlight', 'offline'],
        category: 'Araçlar',
        run: () => toggleReadingListModal()
      },
      {
        id: 'pip',
        title: 'Küçük Pencerede Oynat (PiP)',
        subtitle: 'Aktif sayfadaki videoyu yüzen pencereye al',
        keywords: ['pip', 'video', 'picture'],
        category: 'Araçlar',
        run: () => void window.api.togglePictureInPicture()
      },
      {
        id: 'incognito',
        title: 'Yeni Gizli Pencere Aç',
        subtitle: 'Bellek-içi geçici gizli oturum',
        shortcut: 'Ctrl+Shift+P',
        keywords: ['gizli', 'incognito', 'private'],
        category: 'Araçlar',
        run: () => void window.api.openIncognitoWindow()
      },
      {
        id: 'history',
        title: 'Tarama Geçmişi',
        subtitle: 'Ziyaret edilen sayfaları ara',
        shortcut: 'Ctrl+Y',
        keywords: ['geçmiş', 'history'],
        category: 'Araçlar',
        run: () => toggleHistoryModal()
      },
      {
        id: 'downloads',
        title: 'İndirilenler',
        subtitle: 'İndirme yöneticisini aç',
        shortcut: 'Ctrl+J',
        keywords: ['indir', 'downloads'],
        category: 'Araçlar',
        run: () => toggleDownloadsModal()
      },
      {
        id: 'find-in-page',
        title: 'Sayfada Bul',
        subtitle: 'Aktif sayfada metin ara',
        shortcut: 'Ctrl+F',
        keywords: ['bul', 'find', 'ara'],
        category: 'Araçlar',
        run: () => openFindInPage()
      },
      {
        id: 'print',
        title: 'Yazdır / PDF Olarak Kaydet',
        subtitle: 'Aktif sayfayı yazdır veya PDF çıkar',
        shortcut: 'Ctrl+P',
        keywords: ['yazdır', 'print', 'pdf'],
        category: 'Araçlar',
        run: () => printActivePage()
      },
      {
        id: 'shortcuts',
        title: 'Klavye Kısayolları Rehberi',
        subtitle: 'Tüm Nitorel Surf kısayollarını gör',
        shortcut: 'F1',
        keywords: ['kısayol', 'shortcut', 'yardım'],
        category: 'Araçlar',
        run: () => toggleShortcutsModal()
      },
      {
        id: 'settings',
        title: 'Ayarları Aç',
        subtitle: 'Nitorel, gizlilik, bellek tasarrufu ve görünüm ayarları',
        shortcut: 'Ctrl+,',
        keywords: ['ayar', 'settings', 'tercih'],
        category: 'Araçlar',
        run: () => void window.api.openSettings()
      }
    ]

    // Dynamic workspace switch commands
    $workspacesStore.workspaces.forEach((ws, idx) => {
      cmds.push({
        id: `ws-switch-${ws.id}`,
        title: `Çalışma Alanı: ${ws.name}`,
        subtitle:
          ws.id === $workspacesStore.activeWorkspaceId
            ? 'Şu an aktif çalışma alanı'
            : `${ws.name} çalışma alanına geç`,
        shortcut: idx < 4 ? `Ctrl+Alt+${idx + 1}` : undefined,
        keywords: ['workspace', 'çalışma alanı', 'space', ws.name],
        category: 'Çalışma Alanı',
        run: () => switchToWorkspace(ws.id)
      })
    })

    if (active && !active.pinned) {
      const currentWs = getTabWorkspaceId($workspacesStore, active.id)
      for (const ws of $workspacesStore.workspaces) {
        if (ws.id === currentWs) continue
        cmds.push({
          id: `ws-move-${ws.id}`,
          title: `Aktif Sekmeyi Taşı: ${ws.name}`,
          subtitle: `Sekmeyi ${ws.name} çalışma alanına taşı ve oraya geç`,
          keywords: ['taşı', 'move', 'workspace', 'çalışma alanı', ws.name],
          category: 'Çalışma Alanı',
          run: () => {
            assignTabToWorkspace(active.id, ws.id)
            setActiveWorkspace(ws.id)
          }
        })
      }
    }

    cmds.push({
      id: 'ws-create',
      title: 'Yeni Çalışma Alanı Oluştur',
      subtitle: 'Sekmeleri ayırmak için yeni bir çalışma alanı ekle',
      keywords: ['workspace', 'yeni', 'alan', 'space'],
      category: 'Çalışma Alanı',
      run: () => {
        const nextNum = $workspacesStore.workspaces.length + 1
        const created = createNewWorkspace(`Alan ${nextNum}`, 'plum')
        if (created) switchToWorkspace(created.id)
      }
    })

    return cmds
  })

  const toggleScreenshotModal = () => {
    window.api.focusMainRenderer()
    const next = !screenshotModalOpen
    closeOverlayModals()
    screenshotModalOpen = next
  }

  const toggleShortcutsModal = () => {
    window.api.focusMainRenderer()
    const next = !shortcutsModalOpen
    closeOverlayModals()
    shortcutsModalOpen = next
  }

  const toggleReadingListModal = () => {
    window.api.focusMainRenderer()
    const next = !readingListModalOpen
    closeOverlayModals()
    readingListModalOpen = next
  }

  const applyPageZoom = async (direction: 'in' | 'out' | 'reset') => {
    const view = tabsService.activeTab?.view
    const webContents = view?.webContents
    if (!view || !webContents) return
    if (direction === 'reset') {
      await webContents.setZoomFactor(1.0)
      return
    }
    const currZoom = view.zoomFactorValue || (await webContents.getZoomFactor()) || 1.0
    const nextZoom = direction === 'in' ? currZoom + 0.1 : currZoom - 0.1
    await webContents.setZoomFactor(nextZoom)
  }

  const printActivePage = () => {
    const webContents = tabsService.activeTab?.view?.webContents
    if (webContents) {
      void webContents.print()
    } else {
      window.print()
    }
  }

  // TODO: move into searchinput directly?
  const handleSearchInput = useDebounce((value: string) => {
    tabsService.activeTab?.view?.webContents.updatePageQuery(value)
  }, 100)

  // Listen for settings changes and apply color scheme
  onMount(() => {
    const unsubscribe = config.settings.subscribe((settings) => {
      const appStyle = settings?.app_style || 'light'
      document.documentElement.dataset.colorScheme = appStyle
      document.documentElement.style.colorScheme = appStyle
    })
    return unsubscribe
  })

  onMount(() => {
    let unsub
    wait(500).then(() => (unsub = prepareContextMenu(true)))
    return () => unsub?.()
  })
  onDestroy(
    debugMode.subscribe((v) => {
      window.LOG_DEBUG = v
    })
  )
  onMount(async () => {
    log.debug('Core component mounted')
    // Initialize tab orientation from saved config
    initializeTabOrientation()

    if (isWindows()) document.body.classList.add('os_windows')
    if (isMac()) document.body.classList.add('os_mac')
    if (isLinux()) document.body.classList.add('os_linux')

    const settings = config.settingsValue
    log.debug('User settings:', settings)

    await tabsService.ready

    // @ts-ignore
    window.setLogLevel = (level: LogLevel) => {
      setLogLevel(level)

      return level
    }

    shortcutsManager.registerHandler(ShortcutActions.TOGGLE_DEBUG_MODE, () => {
      debugMode.update((mode) => !mode)

      if ($debugMode) {
        log.info('Setting log to warn')
        setLogLevel('warn')
      } else {
        setLogLevel('verbose')
        log.info('Setting log to verbose')
      }

      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.NEW_TAB, () => {
      log.debug('Creating new tab (CMD+T)')

      if (
        viewManager.sidebarViewOpen &&
        [ViewType.NotebookHome, ViewType.Notebook].includes(
          viewManager.activeSidebarView?.typeValue
        )
      )
        viewManager.setSidebarState({ open: false })

      tabsService.openNewTabPage()

      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.CLOSE_TAB, () => {
      log.debug('Closing current tab (CMD+W)')

      const activeTab = tabsService.activeTab
      if (!activeTab) {
        log.error('No active tab')
        return true
      }

      tabsService.closeTab(activeTab.id, true)
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.REOPEN_CLOSED_TAB, () => {
      log.debug('Reopening last closed tab (CMD+Shift+T)')
      tabsService.reopenLastClosed()
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.EDIT_TAB_URL, () => {
      window.api.focusMainRenderer()
      // TODO: This should target the active wcv if it has a locationbar attached, not just the "active tab"
      activeTabNavigationBar.setIsEditingLocation(true)
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.FIND_IN_PAGE, () => {
      openFindInPage()
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.FIND_NEXT, () => {
      if (!findInPageOpen) return false
      findInPageBar?.findNext()
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.FIND_PREVIOUS, () => {
      if (!findInPageOpen) return false
      findInPageBar?.findPrevious()
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.FIND_NEXT_F3, () => {
      if (!findInPageOpen) return false
      findInPageBar?.findNext()
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.FIND_PREVIOUS_F3, () => {
      if (!findInPageOpen) return false
      findInPageBar?.findPrevious()
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.PRINT_PAGE, () => {
      printActivePage()
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.OPEN_HISTORY, () => {
      toggleHistoryModal()
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.OPEN_DOWNLOADS, () => {
      toggleDownloadsModal()
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.OPEN_TAB_SEARCH, () => {
      toggleTabSearchModal('')
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.OPEN_COMMAND_PALETTE, () => {
      toggleTabSearchModal('> ')
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.TOGGLE_COMPACT_MODE, () => {
      toggleCompactMode()
      compactSidebarRevealed = false
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.TOGGLE_SPLIT_VIEW, () => {
      void toggleSplitViewAction()
      return true
    })

    const workspaceSwitchActions = [
      ShortcutActions.SWITCH_WORKSPACE_1,
      ShortcutActions.SWITCH_WORKSPACE_2,
      ShortcutActions.SWITCH_WORKSPACE_3,
      ShortcutActions.SWITCH_WORKSPACE_4
    ]
    workspaceSwitchActions.forEach((action, idx) => {
      shortcutsManager.registerHandler(action, () => {
        switchToWorkspaceByIndex(idx)
        return true
      })
    })

    shortcutsManager.registerHandler(ShortcutActions.NEW_INCOGNITO_WINDOW, () => {
      void window.api.openIncognitoWindow()
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.TOGGLE_READER_MODE, () => {
      void window.api.toggleReaderMode()
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.OPEN_SCREENSHOT, () => {
      toggleScreenshotModal()
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.OPEN_SHORTCUTS, () => {
      toggleShortcutsModal()
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.OPEN_READING_LIST, () => {
      toggleReadingListModal()
      return true
    })

    const onOpenDownloadsEvent = () => toggleDownloadsModal()
    window.addEventListener('surf:open-downloads', onOpenDownloadsEvent)
    unsubs.push(() => window.removeEventListener('surf:open-downloads', onOpenDownloadsEvent))

    const onOpenScreenshotEvent = () => toggleScreenshotModal()
    window.addEventListener('surf:open-screenshot', onOpenScreenshotEvent)
    unsubs.push(() => window.removeEventListener('surf:open-screenshot', onOpenScreenshotEvent))

    const onSwitchWorkspaceEvent = (event: Event) => {
      const wsId = (event as CustomEvent<string>).detail
      if (wsId) switchToWorkspace(wsId)
    }
    window.addEventListener('surf:switch-workspace', onSwitchWorkspaceEvent)
    unsubs.push(() => window.removeEventListener('surf:switch-workspace', onSwitchWorkspaceEvent))

    const onOpenGlanceEvent = (event: Event) => {
      const targetUrl = (event as CustomEvent<string>).detail
      if (targetUrl) openGlancePreview(targetUrl)
    }
    window.addEventListener('surf:open-glance', onOpenGlanceEvent)
    unsubs.push(() => window.removeEventListener('surf:open-glance', onOpenGlanceEvent))

    unsubs.push(
      keyboardManager.register('Escape', () => {
        if (
          historyModalOpen ||
          downloadsModalOpen ||
          tabSearchModalOpen ||
          screenshotModalOpen ||
          shortcutsModalOpen ||
          readingListModalOpen ||
          glanceUrl !== null
        ) {
          closeOverlayModals()
          return true
        }
        if (!findInPageOpen) return false
        findInPageBar?.clearAndClose()
        return true
      })
    )

    if (window.preloadEvents?.onFindInPage) {
      unsubs.push(window.preloadEvents.onFindInPage(() => openFindInPage()))
    }
    if (window.preloadEvents?.onPrintActivePage) {
      unsubs.push(window.preloadEvents.onPrintActivePage(() => printActivePage()))
    }
    if (window.preloadEvents?.onPageZoom) {
      unsubs.push(window.preloadEvents.onPageZoom((dir) => void applyPageZoom(dir)))
    }
    if (window.preloadEvents?.onOpenHistory) {
      unsubs.push(window.preloadEvents.onOpenHistory(() => toggleHistoryModal()))
    }
    if (window.preloadEvents?.onOpenDownloads) {
      unsubs.push(window.preloadEvents.onOpenDownloads(() => toggleDownloadsModal()))
    }
    if (window.preloadEvents?.onOpenTabSearch) {
      unsubs.push(window.preloadEvents.onOpenTabSearch(() => toggleTabSearchModal('')))
    }
    if (window.preloadEvents?.onOpenCommandPalette) {
      unsubs.push(window.preloadEvents.onOpenCommandPalette(() => toggleTabSearchModal('> ')))
    }
    if (window.preloadEvents?.onOpenGlance) {
      unsubs.push(window.preloadEvents.onOpenGlance((url) => openGlancePreview(url)))
    }
    if (window.preloadEvents?.onToggleCompactMode) {
      unsubs.push(
        window.preloadEvents.onToggleCompactMode(() => {
          toggleCompactMode()
          compactSidebarRevealed = false
        })
      )
    }
    if (window.preloadEvents?.onToggleSplitView) {
      unsubs.push(window.preloadEvents.onToggleSplitView(() => void toggleSplitViewAction()))
    }
    if (window.preloadEvents?.onSwitchWorkspaceIndex) {
      unsubs.push(
        window.preloadEvents.onSwitchWorkspaceIndex((idx) => switchToWorkspaceByIndex(idx))
      )
    }
    if (window.preloadEvents?.onStartScreenshotPicker) {
      unsubs.push(window.preloadEvents.onStartScreenshotPicker(() => toggleScreenshotModal()))
    }
    if (window.preloadEvents?.onOpenCheatSheet) {
      unsubs.push(window.preloadEvents.onOpenCheatSheet(() => toggleShortcutsModal()))
    }
    if (window.preloadEvents?.onOpenReadingList) {
      unsubs.push(window.preloadEvents.onOpenReadingList(() => toggleReadingListModal()))
    }

    const tabSwitchActions = [
      ShortcutActions.SWITCH_TO_TAB_1,
      ShortcutActions.SWITCH_TO_TAB_2,
      ShortcutActions.SWITCH_TO_TAB_3,
      ShortcutActions.SWITCH_TO_TAB_4,
      ShortcutActions.SWITCH_TO_TAB_5,
      ShortcutActions.SWITCH_TO_TAB_6,
      ShortcutActions.SWITCH_TO_TAB_7,
      ShortcutActions.SWITCH_TO_TAB_8,
      ShortcutActions.SWITCH_TO_TAB_9
    ]

    tabSwitchActions.forEach((action, index) => {
      shortcutsManager.registerHandler(action, () => {
        const tabIndex = index
        const tabs = tabsService.tabs

        if (tabs.length > tabIndex) {
          const targetTab = tabs[tabIndex]
          log.debug(`Switching to tab ${tabIndex + 1} (${targetTab.id})`)
          tabsService.setActiveTab(targetTab.id, true)
        }
        return true
      })
    })

    //shortcutsManager.registerHandler(ShortcutActions.SWITCH_TO_LAST_TAB, () => {
    //  const tabs = tabsService.tabs
    //  if (tabs.length > 0) {
    //    const lastTab = tabs.at(-1)
    //    log.debug(`Switching to last tab (${lastTab.id})`)
    //    tabsService.setActiveTab(lastTab.id, true)
    //  }
    //  return true
    //})

    shortcutsManager.registerHandler(ShortcutActions.TOGGLE_SIDEBAR, () => {
      if (
        [ViewType.NotebookHome, ViewType.Notebook].includes(tabsService.activeTab?.view?.typeValue)
      ) {
        tabsService.delete(tabsService.activeTabIdValue)
      }
      viewManager.setSidebarState({ open: !viewManager.sidebarViewOpen })
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.TOGGLE_TAB_ORIENTATION, () => {
      log.debug('Toggling tab orientation (CMD+O)')
      toggleTabOrientation().catch((error) => {
        log.error('Failed to toggle tab orientation:', error)
      })
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.INCREASE_PAGE_ZOOM, async () => {
      log.debug('Increasing page zoom')
      await applyPageZoom('in')
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.DECREASE_PAGE_ZOOM, async () => {
      log.debug('Decreasing page zoom')
      await applyPageZoom('out')
      return true
    })

    shortcutsManager.registerHandler(ShortcutActions.RESET_PAGE_ZOOM, async () => {
      log.debug('Reset page zoom')
      await applyPageZoom('reset')
      return true
    })

    unsubs.push(handlePreloadEvents())

    try {
      await checkAndCreateDemoItems()
    } catch (err) {
      log.error('Error creating demo items:', err)
    }
    // cleanup temporary resources created for chat
    await resourceManager.deleteResourcesByTags([ResourceTag.createdForChat(true)])

    wait(500).then(() => {
      if (tabsService.tabs.length <= 0) {
        tabsService.openNewTabPage()
      }
    })
  })

  onDestroy(() => {
    log.debug('Core component destroyed')
    unsubs.forEach((unsub) => unsub())
    viewManager.onDestroy()
    tabsService.onDestroy()
    browser.onDestroy()
    ai.onDestroy()
  })

  $inspect(tabsService.tabs).with((...e) => {
    log.debug('tabs changed:', e)
  })

  $inspect(tabsService.activeTab).with((...e) => {
    log.debug('active tab changed:', e)
  })

  $inspect(tabsService.activatedTabs).with((...e) => {
    log.debug('activated tabs changed:', e)
  })
</script>

<svelte:window onkeydown={keyboardManager.handleKeyDown} />

<div class="main" class:vertical-layout={$tabOrientation === TabOrientation.Vertical}>
  {#if compactTopBarHidden}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="compact-top-edge"
      style:--ws-accent={WORKSPACE_COLORS[activeWorkspace?.color ?? 'amber'].hex}
      title="Sekme çubuğunu göster (Kompakt Mod: Ctrl+Alt+C)"
      onmouseenter={revealCompactSidebar}
      onclick={revealCompactSidebar}
    ></div>
  {/if}
  {#if $tabOrientation === TabOrientation.Horizontal || !isMac()}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="app-bar"
      class:vertical-layout={$tabOrientation === TabOrientation.Vertical}
      class:compact-hidden={compactTopBarHidden}
      onmouseenter={() => {
        if ($tabOrientation === TabOrientation.Horizontal) revealCompactSidebar()
      }}
      onmouseleave={() => {
        if ($tabOrientation === TabOrientation.Horizontal) scheduleHideCompactSidebar()
      }}
    >
      <div class="tabs">
        {#if !isMac()}
          <div class="windows-menu-button">
            <Button onclick={window.api.showAppMenuPopup} square size="md">
              <Icon name="menu" size="1.1em" />
            </Button>
          </div>
        {/if}
        {#if $tabOrientation === TabOrientation.Horizontal}
          <TabsListWrapper orientation={$tabOrientation} />
        {/if}

        {#if !isMac()}
          <AltWindowControls />
        {/if}
      </div>
    </div>
  {/if}

  <main class:vertical-layout={$tabOrientation === TabOrientation.Vertical}>
    {#if $tabOrientation === TabOrientation.Vertical}
      {#if $compactModeStore.enabled && !compactSidebarRevealed}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
          class="compact-hover-edge"
          style:--ws-accent={WORKSPACE_COLORS[activeWorkspace?.color ?? 'amber'].hex}
          title="Kenar çubuğunu göster (Kompakt Mod: Ctrl+Alt+C)"
          onmouseenter={revealCompactSidebar}
          onclick={revealCompactSidebar}
        >
          <span class="compact-edge-pill"></span>
        </div>
      {/if}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class="vertical-tabs-container"
        class:compact-hidden={$compactModeStore.enabled && !compactSidebarRevealed}
        onmouseenter={revealCompactSidebar}
        onmouseleave={scheduleHideCompactSidebar}
      >
        <TabsListWrapper orientation={$tabOrientation} />
      </div>
    {/if}

    <div class="tab-view">
      {#if activeTabView}
        <NavigationBar
          bind:this={activeTabNavigationBar}
          view={activeTabView}
          onsearchinput={handleSearchInput}
          tab={tabsService.activeTab}
        >
          {#snippet leftChildren()}
            <Button
              size="md"
              square
              class="sidebar-toggle-btn"
              active={$compactModeStore.enabled}
              title={$compactModeStore.enabled
                ? 'Kenar çubuğunu göster (Ctrl+Alt+C)'
                : 'Kenar çubuğunu gizle (Ctrl+Alt+C)'}
              aria-label={$compactModeStore.enabled ? 'Kenar çubuğunu göster' : 'Kenar çubuğunu gizle'}
              onclick={() => {
                toggleCompactMode()
                compactSidebarRevealed = false
              }}
            >
              <Icon name="sidebar.left" size="1.2em" />
            </Button>
          {/snippet}
          {#snippet rightChildren()}
            {#if $compactModeStore.enabled}
              <button
                type="button"
                class="nav-pill-btn compact-pill"
                title="Kompakt Mod aktif — çıkmak için tıkla (Ctrl+Alt+C)"
                onclick={() => {
                  toggleCompactMode()
                  compactSidebarRevealed = false
                }}
              >
                Odak
              </button>
            {/if}
            {#if splitActive}
              <button
                type="button"
                class="nav-pill-btn split-pill"
                title="Bölünmüş görünümü kapat (Ctrl+Alt+V)"
                onclick={() => closeSplitView()}
              >
                Bölünmüş ✕
              </button>
            {/if}
            <NitorelAccountButton sync={nitorelSync} />
          {/snippet}
        </NavigationBar>
        <FindInPageBar
          bind:this={findInPageBar}
          view={activeTabView}
          open={findInPageOpen}
          onClose={() => {
            findInPageOpen = false
          }}
        />
      {/if}
      <div
        class="tab-contents"
        class:split-active={splitActive}
        class:dragging-split={draggingSplitDivider}
        style:--split-ratio={`${$splitViewStore.ratio}%`}
        bind:this={tabContentsElement}
      >
        {#each tabsService.tabs as tab, idx (tab.id)}
          {#if tabsService.activatedTabs.includes(tab.id) || (splitActive && secondarySplitTab?.id === tab.id)}
            {@const isPrimary = tabsService.activeTab?.id === tab.id}
            {@const isSecondary = splitActive && secondarySplitTab?.id === tab.id}
            <div
              class="tab-slot"
              class:primary-split={splitActive && isPrimary}
              class:secondary-split={isSecondary}
            >
              <WebContentsView
                view={tabsService.tabs[idx].view}
                active={isPrimary || isSecondary}
                location={ViewLocation.Tab}
              />
            </div>
          {/if}
        {/each}

        {#if splitActive && secondarySplitTab}
          <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
          <div
            class="split-divider"
            role="separator"
            aria-orientation="vertical"
            aria-label="Bölünmüş görünüm boyutunu ayarla"
            title="Sürükleyerek boyutlandır · Çift tıkla %50 sıfırla"
            onmousedown={handleSplitDividerMouseDown}
            ondblclick={() => setSplitRatio(DEFAULT_SPLIT_RATIO)}
          ></div>

          <div class="split-secondary-bar">
            <span class="split-badge">Yan Sekme</span>
            <span class="split-title" title={secondarySplitTab.view.urlValue || ''}>
              {secondarySplitTab.customTitle ||
                secondarySplitTab.view.titleValue ||
                secondarySplitTab.view.urlValue ||
                'Sekme'}
            </span>
            <div class="split-bar-actions">
              <button
                type="button"
                class="split-bar-btn"
                title="Sol ve sağ sekmeyi takas et"
                onclick={() => void swapSplitTabs()}
              >
                ⇄ Takas
              </button>
              <button
                type="button"
                class="split-bar-btn"
                title="Bu sekmeyi ana görünüme büyüt"
                onclick={() => void promoteSplitToPrimary()}
              >
                Büyüt
              </button>
              <button
                type="button"
                class="split-bar-btn"
                title="Bölünmüş görünümü kapat (Ctrl+Alt+V)"
                onclick={() => closeSplitView()}
              >
                ✕
              </button>
            </div>
          </div>
        {/if}
      </div>
    </div>

    <AppSidebar />
  </main>
  <HistoryModal
    open={historyModalOpen}
    onClose={() => {
      historyModalOpen = false
    }}
  />
  <DownloadsModal
    open={downloadsModalOpen}
    onClose={() => {
      downloadsModalOpen = false
    }}
  />
  <TabSearchModal
    open={tabSearchModalOpen}
    initialQuery={tabSearchInitialQuery}
    commands={paletteCommands}
    onClose={() => {
      tabSearchModalOpen = false
      tabSearchInitialQuery = ''
    }}
  />
  <GlanceModal
    url={glanceUrl}
    onClose={() => {
      glanceUrl = null
    }}
    onPromoteToTab={(targetUrl) => {
      void tabsService.create(targetUrl, { active: true, activate: true })
    }}
    onOpenInSplit={(targetUrl) => {
      void openUrlInSplitView(targetUrl)
    }}
  />
  <ScreenshotModal
    open={screenshotModalOpen}
    onClose={() => {
      screenshotModalOpen = false
    }}
  />
  <ShortcutsModal
    open={shortcutsModalOpen}
    onClose={() => {
      shortcutsModalOpen = false
    }}
  />
  <ReadingListModal
    open={readingListModalOpen}
    onClose={() => {
      readingListModalOpen = false
    }}
  />
</div>

<style lang="scss">
  :global(html) {
    height: 100vh;
    width: 100vw;
    overflow: hidden;
    font-family: Inter, sans-serif;
    font-size: 16px;
  }

  .main {
    width: 100%;
    height: 100%;
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background: light-dark(var(--app-background), var(--app-background-dark));
    display: flex;
    flex-direction: column;

    &.vertical-layout {
      flex-direction: column;
      background: light-dark(var(--app-background), var(--app-background-dark));
    }
  }

  .app-bar {
    :global(body.os_mac) & {
      padding-left: 5rem;
    }

    &.vertical-layout {
      //height: 40px;
      min-height: 32px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 8px;
      app-region: drag;

      :global(body.os_mac) & {
        padding-left: 5rem;
      }
    }
  }

  .tabs {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 5px;
    app-region: drag;
    gap: 10px;
  }

  main {
    height: 100%;
    display: flex;
    justify-content: end;

    &.vertical-layout {
      flex: 1;
      display: flex;
      height: calc(100% - 32px);
      justify-content: unset;
      overflow: hidden;
    }
  }

  .tab-view {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-width: 0;
    width: 100%;
    flex-grow: 0;
    flex-shrink: 1;
  }
  .tab-contents {
    flex: 1;
    min-height: 0;
    width: 100%;
    position: relative;
  }

  .overlay {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    pointer-events: none;
    z-index: 1000;
  }

  :global(:root) {
    --text: #5e5a53;
    --text-p3: rgb(94, 90, 83);
    --text-light: #6c6760;
    --background-dark: radial-gradient(
      143.56% 143.56% at 50% -43.39%,
      #f7f2e8 0%,
      #f7f2e8 50%,
      #e9e4db 100%
    );
    --background-dark-p3: radial-gradient(
      143.56% 143.56% at 50% -43.39%,
      rgb(247, 242, 232) 0%,
      rgb(247, 242, 232) 50%,
      rgb(233, 228, 219) 100%
    );
    --background-accent: #ffffff;
    --background-accent-p3: color(display-p3 1 1 1);
    --border-color: #e7e2d888;
    --outline-color: #e7e2d880;
    --primary: #4982a5;
    --primary-dark: #9f9b93;
    --green: #42728f;
    --red: #f24441;
    --orange: #c7843e;
    --border-width: 0.5px;
    --border-color: #75706960;
    --color-brand: #794448;
    --color-brand-muted: #794448ba;
    --color-brand-dark: #d07e87;

    --border-radius: 18px;
  }

  /// DRAG AND DROP
  :global(::view-transition-group(*)) {
    animation-duration: 170ms;
    animation-timing-function: ease;
  }

  :global(*[data-drag-preview]) {
    overflow: clip !important;
    position: fixed !important;
    top: 0 !important;
    left: 0 !important;

    pointer-events: none !important;
    user-select: none !important;

    width: var(--drag-width, auto);
    height: var(--drag-height, auto);
    opacity: 90%;
    box-shadow:
      0px 2px 3px 2px rgba(27, 23, 18, 0.045),
      0px 1px 4px 0px rgba(27, 23, 18, 0.145);

    transform-origin: center center !important;
    translate: var(--drag-offsetX, 0px) var(--drag-offsetY, 0px) 0px !important;
    transform: translate(-50%, -50%) scale(var(--drag-scale, 1)) rotate(var(--drag-tilt, 0)) !important;
    will-change: transform !important;

    transition:
      //translate 235ms cubic-bezier(0, 1.22, 0.73, 1.13),
     // translate 175ms cubic-bezier(0, 1, 0.73, 1.13),
      translate 235ms cubic-bezier(0, 1.22, 0.73, 1.13),
      transform 235ms cubic-bezier(0, 1.22, 0.73, 1.13),
      opacity 235ms cubic-bezier(0, 1.22, 0.73, 1.13),
      border 135ms cubic-bezier(0, 1.22, 0.73, 1.13),
      width 175ms cubic-bezier(0.4, 0, 0.2, 1),
      height 175ms cubic-bezier(0.4, 0, 0.2, 1) !important;

    // NOTE: Old ones kept for future tinkering
    /*transform-origin: center center;
    transform: translate(-50%, -50%) translate(var(--drag-offsetX, 0px), var(--drag-offsetY, 0px))
      scale(var(--drag-scale, 1)) scale(var(--drag-scaleX, 1), var(--drag-scaleY, 1))
      rotate(var(--drag-tilt, 0)) scale(var(--scale, 1)) !important;
    transition:
      transform 235ms cubic-bezier(0, 1.22, 0.73, 1.13),
      opacity 235ms cubic-bezier(0, 1.22, 0.73, 1.13),
      border 135ms cubic-bezier(0, 1.22, 0.73, 1.13) !important;*/
  }
  :global(body[data-dragging]:has([data-drag-target^='webview'])) {
    // NOTE: Only kinda works sometimes, still ahve to debug how/if we can reliably
    // have custom cursors during native dndn.
    //cursor: wait !important;
  }

  /* Necessary so that image & pdf view dont prevent dragging */
  :global(body[data-dragging] webview:not([data-drag-zone])) {
    pointer-events: none !important;
  }

  /* Necessary so that inputs dont go all janky wanky  */
  :global(body[data-dragging] input:not([data-drag-zone])) {
    pointer-events: none !important;
  }

  :global(.dragcula-drop-indicator) {
    --color: #4982a5;
    --dotColor: white;
    --inset: 3%;
    background: var(--color);
    transition:
      top 100ms cubic-bezier(0.2, 0, 0, 1),
      left 100ms cubic-bezier(0.2, 0, 0, 1);
  }

  /* Visual indicators for fine-grained drop positions */
  // :global(.dragcula-drop-indicator[data-drop-position='before']) {
  //   --color: #4d8ab2; /* Green for "before" */
  // }

  // :global(.dragcula-drop-indicator[data-drop-position='after']) {
  //   --color: #ff0000; /* Red for "after" */
  // }

  // :global(.dragcula-drop-indicator[data-drop-position='on']) {
  //   --color: #c2813c; /* Orange for "on" */
  // }
  :global(.dragcula-drop-indicator.dragcula-axis-vertical) {
    left: var(--inset);
    right: var(--inset);
    height: 2px;
    transform: translateY(-50%);
  }
  :global(.dragcula-drop-indicator.dragcula-axis-horizontal) {
    top: var(--inset);
    bottom: var(--inset);
    width: 2px;
    transform: translateX(-50%);
  }
  :global(.dragcula-drop-indicator.dragcula-axis-both) {
    left: 0;
    top: 0;
    width: 2px;
    height: 3rem;
    transform: translateY(-50%);
  }

  :global(.dragcula-drop-indicator.dragcula-axis-vertical::before) {
    content: '';
    position: absolute;
    top: 0;
    left: 0;
    transform: translate(-50%, calc(-50% + 1px));
    width: 7px;
    height: 7px;
    border-radius: 5px;
    background: var(--dotColor);
    border: 2px solid var(--color);
  }
  :global(.dragcula-drop-indicator.dragcula-axis-vertical::after) {
    content: '';
    position: absolute;
    top: 0;
    right: -6px;
    transform: translate(-50%, calc(-50% + 1px));
    width: 7px;
    height: 7px;
    border-radius: 5px;
    background: var(--dotColor);
    border: 2px solid var(--color);
  }
  :global(.dragcula-drop-indicator.dragcula-axis-horizontal::before) {
    content: '';
    position: absolute;
    bottom: 0;
    left: 0;
    transform: translate(calc(-50% + 1px), calc(-50% + 6px));
    width: 7px;
    height: 7px;
    border-radius: 50px;
    background: var(--dotColor);
    border: 2px solid var(--color);
  }
  :global(.dragcula-drop-indicator.dragcula-axis-horizontal::after) {
    content: '';
    position: absolute;
    top: -4px;
    left: 0;
    transform: translate(calc(-50% + 1px), calc(-50% + 6px));
    width: 7px;
    height: 7px;
    border-radius: 50px;
    background: var(--dotColor);
    border: 2px solid var(--color);
  }
  :global(.dragcula-drop-indicator.dragcula-axis-both::before) {
    content: '';
    position: absolute;
    bottom: 0;
    left: 0;
    transform: translate(calc(-50% + 1px), calc(-50% + 6px));
    width: 7px;
    height: 7px;
    border-radius: 50px;
    background: var(--dotColor);
    border: 2px solid var(--color);
  }
  :global(.dragcula-drop-indicator.dragcula-axis-both::after) {
    content: '';
    position: absolute;
    top: -4px;
    left: 0;
    transform: translate(calc(-50% + 1px), calc(-50% + 6px));
    width: 7px;
    height: 7px;
    border-radius: 50px;
    background: var(--dotColor);
    border: 2px solid var(--color);
  }

  :global([data-drag-zone][axis='vertical']) {
    // This is needed to prevent margin collapse when the first child has margin-top. Without this, it will move the container element instead.
    padding-top: 1px;
    //margin-top: -1px;
  }

  .windows-menu-button {
    app-region: no-drag;
  }

  .vertical-app-bar {
    height: 40px;
    min-height: 32px;
    background: light-dark(var(--app-background), var(--app-background-dark));
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 8px;
    app-region: drag;

    :global(body.os_mac) & {
      padding-left: 5rem;
    }

    .windows-menu-button {
      app-region: no-drag;
    }

    .mac-traffic-lights-spacer {
      width: 5rem;
      height: 100%;
    }
  }

  .vertical-main {
    flex: 1;
    display: flex;
    height: calc(100% - 32px);
    overflow: hidden;
  }

  .vertical-tabs-container {
    flex-shrink: 0;
    height: 100%;

    &.compact-hidden {
      display: none;
    }
  }

  .app-bar.compact-hidden {
    display: none;
  }

  .compact-top-edge {
    height: 6px;
    flex-shrink: 0;
    width: 100%;
    cursor: pointer;
    background: color-mix(in srgb, var(--ws-accent, #c9853e) 35%, transparent);
    opacity: 0.5;
    transition: opacity 120ms ease;

    &:hover {
      opacity: 1;
    }
  }

  .compact-hover-edge {
    width: 10px;
    flex-shrink: 0;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    background: transparent;
    transition: background-color 120ms ease;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.06), rgba(255, 255, 255, 0.08));
    }

    .compact-edge-pill {
      width: 3px;
      height: 44px;
      border-radius: 999px;
      background: var(--ws-accent, #c9853e);
      opacity: 0.72;
    }
  }

  .nav-pill-btn {
    padding: 3px 9px;
    border-radius: 999px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(255, 255, 255, 0.18));
    background: light-dark(rgba(201, 133, 62, 0.14), rgba(201, 133, 62, 0.24));
    color: light-dark(#8b4f12, #f4c892);
    font-size: 0.72rem;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
    app-region: no-drag;

    &:hover {
      filter: brightness(1.06);
    }

    &.split-pill {
      background: light-dark(rgba(73, 130, 165, 0.15), rgba(73, 130, 165, 0.26));
      color: light-dark(#2a5d7d, #9fd0ec);
    }
  }

  .tab-slot {
    position: absolute;
    inset: 0;

    &.primary-split {
      right: auto;
      width: var(--split-ratio, 50%);
    }

    &.secondary-split {
      left: calc(var(--split-ratio, 50%) + 6px);
      top: 34px;
      right: 0;
      bottom: 0;
      width: auto;
      height: auto;
    }
  }

  .split-divider {
    position: absolute;
    top: 0;
    bottom: 0;
    left: var(--split-ratio, 50%);
    width: 6px;
    z-index: 40;
    cursor: col-resize;
    background: light-dark(rgba(27, 23, 18, 0.12), rgba(255, 255, 255, 0.14));
    transition: background-color 120ms ease;

    &:hover,
    .dragging-split & {
      background: light-dark(#c9853e, #d4924d);
    }
  }

  .split-secondary-bar {
    position: absolute;
    top: 0;
    left: calc(var(--split-ratio, 50%) + 6px);
    right: 0;
    height: 34px;
    z-index: 35;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 10px;
    background: light-dark(var(--nt-paper, #fbf6ec), #1f1c19);
    color: light-dark(var(--nt-ink, #1b1712), #f4eee3);
    border-bottom: 1px solid light-dark(rgba(27, 23, 18, 0.12), rgba(255, 255, 255, 0.12));
  }

  .split-badge {
    font-size: 0.68rem;
    font-weight: 700;
    padding: 2px 7px;
    border-radius: 999px;
    background: light-dark(rgba(73, 130, 165, 0.16), rgba(73, 130, 165, 0.28));
    color: light-dark(#2a5d7d, #9fd0ec);
    flex-shrink: 0;
  }

  .split-title {
    flex: 1;
    min-width: 0;
    font-size: 0.78rem;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .split-bar-actions {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  .split-bar-btn {
    padding: 3px 8px;
    border-radius: 6px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.14), rgba(255, 255, 255, 0.16));
    background: transparent;
    color: inherit;
    font-size: 0.72rem;
    font-weight: 600;
    cursor: pointer;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.07), rgba(255, 255, 255, 0.1));
    }
  }
</style>
