<script lang="ts">
  import { adblockSiteStatus } from '../../../../main/adblockAllowlist'
  import { Icon } from '@deta/icons'
  import { Button, ResourceLoader } from '@deta/ui'
  import BreadcrumbItems from './BreadcrumbItems.svelte'
  import { fromStore, writable } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import LocationBar from './LocationBar.svelte'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)
  import { onMount, type Snippet } from 'svelte'
  import NavigationBarGroup from './NavigationBarGroup.svelte'
  import SaveState from './SaveState.svelte'
  import { isInternalRendererURL, isModKeyPressed } from '@deta/utils'
  import { useConfig } from '@deta/services'
  import { Resource, useResourceManager } from '@deta/services/resources'
  import { useViewManager, ViewType, type WebContentsView } from '@deta/services/views'
  import DownloadsIndicator from './DownloadsIndicator.svelte'
  import { useBrowser } from '@deta/services/browser'
  import { GITHUB_VIEWS, isGitHubUrl } from '../../stores/githubPanel'
  import { NITO_PANEL_URL, isNitoPanelUrl } from '../../stores/nitoPanel'
  import { MARKS_WRITINGS_URL, isMarksWritingsUrl } from '../../stores/marksWritingsPanel'
  import {
    FEEDCRUMB_READER,
    isFeedcrumbUrl,
    feedcrumbLogoUrl,
    readFeedcrumbUnreadCount
  } from '../../stores/feedcrumbIntegration'
  import ResourceMenu from './ResourceMenu.svelte'
  import ExtensionsToolbar from './ExtensionsToolbar.svelte'
  import Overlay from '../Overlays/Overlay.svelte'
  import { ResourceTypes } from '@deta/types'
  import {
    extractTabSleepHost,
    isHostInSleepAllowlist,
    toggleTabSleepAllowlist,
    type TabItem
  } from '@deta/services/tabs'
  import { normalizeDeskCustomization } from '../../../../shared/deskCustomization'

  let {
    view,
    tab,

    // Allow changing the view location url or not
    readonlyLocation = false,

    centeredBreadcrumbs = false,
    hideNavigationControls = false,
    hideSearch = false,
    hideNotebookSidebar = false,
    onsearchinput,

    roundLeftCorner,
    roundRightCorner,

    leftChildren,
    rightChildren
  }: {
    view: WebContentsView
    tab?: TabItem
    centeredBreadcrumbs?: boolean
    hideNotebookSidebar?: boolean
    readonlyLocation?: boolean
    locationInputDisabled?: boolean
    hideNavigationControls?: boolean
    hideSearch?: boolean
    onsearchinput?: (value: string) => void
    leftChildren?: Snippet
    rightChildren?: Snippet

    // sheeeeet not timmmmeee
    roundLeftCorner?: boolean
    roundRightCorner?: boolean
  } = $props()

  export function setIsEditingLocation(v: boolean) {
    isEditingUrl = v
  }
  const resourceManager = useResourceManager()
  const viewManager = useViewManager()
  const browser = useBrowser()
  const config = useConfig()
  const settingsStore = config.settings
  const deskConfig = $derived(normalizeDeskCustomization($settingsStore?.desk_customization))

  const activeViewType = $derived(view.type ?? writable(''))
  const activeViewTypeData = $derived(view.typeData ?? writable({}))

  let notebookSidebarOpen = $state(
    localStorage.getItem('notebook_treeSidebarOpen')
      ? localStorage.getItem('notebook_treeSidebarOpen') === 'true'
      : true
  )

  function toggleNotebookSidebar() {
    notebookSidebarOpen = !notebookSidebarOpen
    localStorage.setItem('notebook_treeSidebarOpen', notebookSidebarOpen.toString())

    if (window.api?.webContentsViewAction) {
      window.api
        .webContentsViewAction(view.id, 'send', {
          channel: 'toggle-notebook-sidebar',
          args: [{ open: notebookSidebarOpen }]
        })
        .catch(console.error)
    }
  }

  const activeLocation = $derived(view.url ?? writable(''))
  const navigationHistory = $derived(view.navigationHistory)
  const navigationHistoryIndex = $derived(view.navigationHistoryIndex)
  const extractedResourceId = $derived(view.extractedResourceId)
  const resourceCreatedByUser = $derived(view.resourceCreatedByUser)
  const zoomFactor = $derived(view.zoomFactor ?? writable(1))
  const zoomPercent = $derived(Math.round(($zoomFactor ?? 1) * 100))
  const showZoomBadge = $derived(zoomPercent !== 100)

  const isWebPageUrl = $derived(/^https?:\/\//i.test($activeLocation ?? ''))
  const isHttpsPage = $derived(/^https:\/\//i.test($activeLocation ?? ''))
  const activePageOrigin = $derived.by(() => {
    try {
      return isWebPageUrl ? new URL($activeLocation).origin : ''
    } catch {
      return ''
    }
  })
  const activePageHost = $derived.by(() => {
    try {
      return isWebPageUrl ? new URL($activeLocation).hostname.toLowerCase() : ''
    } catch {
      return ''
    }
  })
  const activeSleepHost = $derived(extractTabSleepHost($activeLocation))
  const isSiteSleepExempt = $derived(
    isHostInSleepAllowlist($activeLocation, $settingsStore?.tab_sleep_allowlist)
  )

  let siteInfoOpen = $state(false)
  let siteInfoBounds = $state({ x: 240, y: 48, width: 320, height: 340 })
  let sitePermissionsList = $state<
    { sessionId: string; origin: string; permission: string; allowed: boolean }[]
  >([])
  let clearingSiteData = $state(false)
  let siteDataFeedback = $state('')

  function saveSiteZoom(nextFactor: number) {
    const clamped = Math.round(Math.min(2.5, Math.max(0.5, nextFactor)) * 100) / 100
    void view.webContents?.setZoomFactor(clamped)
    if (!activePageOrigin) return
    const current = { ...($settingsStore?.site_zoom_levels ?? {}) }
    if (Math.abs(clamped - 1) < 0.01) {
      delete current[activePageOrigin]
    } else {
      current[activePageOrigin] = clamped
    }
    void window.api?.updateUserConfigSettings?.({ site_zoom_levels: current })
  }

  function stepSiteZoom(delta: number) {
    saveSiteZoom(($zoomFactor ?? 1) + delta)
  }

  function resetPageZoom() {
    saveSiteZoom(1.0)
  }

  $effect(() => {
    const origin = activePageOrigin
    const savedMap = $settingsStore?.site_zoom_levels
    if (!origin || !savedMap) return
    const saved = savedMap[origin]
    if (typeof saved === 'number' && saved >= 0.5 && saved <= 2.5) {
      const current = $zoomFactor ?? 1
      if (Math.abs(current - saved) > 0.02) {
        void view.webContents?.setZoomFactor(saved)
      }
    }
  })

  async function openSiteInfoPopover(event: MouseEvent) {
    event.stopPropagation()
    if (siteInfoOpen) {
      siteInfoOpen = false
      return
    }
    const trigger = event.currentTarget as HTMLElement | null
    if (trigger) {
      const rect = trigger.getBoundingClientRect()
      const width = 328
      const x = Math.max(8, Math.min(Math.round(rect.left - 120), window.innerWidth - width - 8))
      const y = Math.max(40, Math.round(rect.bottom + 6))
      siteInfoBounds = { x, y, width, height: 410 }
    }
    siteDataFeedback = ''
    siteInfoOpen = true
    try {
      const all = (await window.api?.listStoredPermissions?.()) ?? []
      sitePermissionsList = all.filter((p) => p.origin === activePageOrigin)
    } catch {
      sitePermissionsList = []
    }
  }

  async function revokeOriginPermission(item: {
    sessionId: string
    origin: string
    permission: string
  }) {
    try {
      const next =
        (await window.api?.revokeStoredPermission?.(
          item.sessionId,
          item.origin,
          item.permission
        )) ?? []
      sitePermissionsList = next.filter((p) => p.origin === activePageOrigin)
    } catch {
      // quiet
    }
  }

  function toggleSiteNeverSleep() {
    if (!activeSleepHost) return
    const { list } = toggleTabSleepAllowlist($settingsStore?.tab_sleep_allowlist, activeSleepHost)
    void window.api?.updateUserConfigSettings?.({ tab_sleep_allowlist: list })
  }

  async function handleClearCurrentSiteData() {
    if (!activePageOrigin || clearingSiteData) return
    clearingSiteData = true
    siteDataFeedback = ''
    try {
      const res = await window.api?.clearSiteDataForOrigin?.(activePageOrigin)
      if (res?.ok) {
        sitePermissionsList = []
        siteDataFeedback = L(
          'Site çerezleri, depolama ve izinleri temizlendi.',
          'Site cookies, storage, and permissions cleared.'
        )
        view.webContents?.reload()
      }
    } catch {
      siteDataFeedback = L('Site verileri temizlenemedi.', 'Could not clear site data.')
    } finally {
      clearingSiteData = false
    }
  }
  const adblockGloballyEnabled = $derived($settingsStore?.adblockerEnabled !== false)
  const adblockStatus = $derived(
    adblockSiteStatus(activePageHost, $settingsStore?.adblock_allowlist ?? [])
  )
  const isSiteAdblockExempt = $derived(adblockStatus !== 'none')
  const canToggleSiteAdblock = $derived(
    adblockGloballyEnabled &&
      !!activePageHost &&
      adblockStatus !== 'builtin' &&
      adblockStatus !== 'inherited'
  )
  const shieldTooltip = $derived.by(() => {
    const conn = isHttpsPage
      ? L('HTTPS güvenli bağlantı', 'HTTPS secure connection')
      : L('Şifrelenmemiş HTTP bağlantısı', 'Unencrypted HTTP connection')
    if (!adblockGloballyEnabled)
      return L(
        `${conn} · Reklam engelleyici genel olarak kapalı`,
        `${conn} · Ad blocker is globally off`
      )
    if (adblockStatus === 'builtin')
      return L(
        `${conn} · Dahili uyumluluk istisnası: reklam engelleme uygulanmıyor`,
        `${conn} · Built-in compatibility exception: ad blocking is not applied`
      )
    if (adblockStatus === 'inherited')
      return L(
        `${conn} · Üst alan adı istisnası: ayarlardan yönet`,
        `${conn} · Parent domain exception: manage in settings`
      )
    if (adblockStatus === 'user')
      return L(
        `${conn} · Bu sitede duraklatıldı (yeniden açmak için tıkla)`,
        `${conn} · Paused on this site (click to re-enable)`
      )
    return L(
      `${conn} · Reklam engelleme ayarı açık (duraklatmak için tıkla)`,
      `${conn} · Ad blocking is enabled (click to pause)`
    )
  })

  async function toggleSiteAdblockShield() {
    if (!canToggleSiteAdblock) return
    await window.api.setAdblockSiteExempt(activePageHost, adblockStatus !== 'user')
    view.webContents?.reload()
  }

  async function toggleReaderMode() {
    if (!isWebPageUrl) return
    await window.api.toggleReaderMode()
  }

  function openScreenshotModal() {
    window.dispatchEvent(new CustomEvent('surf:open-screenshot'))
  }

  function openPasswordAutofillModal() {
    window.dispatchEvent(new CustomEvent('surf:open-password-autofill'))
  }

  type UpdateBannerState = {
    current: string
    latest: string
    url: string
    notes?: string
    channel?: 'pacman' | 'windows-installer' | 'macos-dmg' | 'manual'
    installHint?: string
  }

  async function handleBrokenSiteRecovery() {
    if (!canToggleSiteAdblock || !activePageHost) return
    await window.api.setAdblockSiteExempt(activePageHost, adblockStatus !== 'user')
    siteInfoOpen = false
    view.webContents?.reload()
  }

  const INITIAL_UPDATE_CHECK_DELAY_MS = 6000
  const UPDATE_RECHECK_INTERVAL_MS = 60 * 60 * 1000

  let updateBanner = $state<UpdateBannerState | null>(null)
  let updateCompact = $state(false)

  function formatUpdateTooltip(banner: UpdateBannerState): string {
    const versionNote = banner.current
      ? L(
          `${banner.latest} (mevcut: ${banner.current})`,
          `${banner.latest} (current: ${banner.current})`
        )
      : banner.latest
    const actionHint =
      banner.channel === 'windows-installer'
        ? L('Windows kurucusunu (.exe) indir', 'Download Windows installer (.exe)')
        : banner.channel === 'macos-dmg'
          ? L('macOS paketini (.dmg) indir', 'Download macOS package (.dmg)')
          : banner.channel === 'pacman'
            ? L(
                'pacman -Syu ile güncelle — yönergeleri aç',
                'Update with pacman -Syu — open instructions'
              )
            : banner.installHint
              ? L(
                  `${banner.installHint} — yönergeleri aç`,
                  `${banner.installHint} — open instructions`
                )
              : L('güncelleme yönergelerini aç', 'open update instructions')
    const base = L(
      `Yeni Nitorel Surf sürümü hazır: ${versionNote} · ${actionHint}`,
      `New Nitorel Surf version available: ${versionNote} · ${actionHint}`
    )
    return banner.notes ? `${base}\n${banner.notes}` : base
  }

  async function runUpdateCheck(force = false) {
    try {
      const res = await window.api.checkForSurfUpdate?.(force)
      if (res?.available && res.latest) {
        if (updateBanner?.latest !== res.latest) {
          updateCompact = false
        }
        updateBanner = {
          current: res.current || '',
          latest: res.latest,
          url: res.url || 'https://nitorel.surf/#kurulum',
          notes: res.notes || '',
          channel: res.channel,
          installHint: res.installHint
        }
      } else if (res && !res.available) {
        updateBanner = null
      }
    } catch {
      // quiet best-effort check
    }
  }

  onMount(() => {
    const initialTimer = setTimeout(() => {
      void runUpdateCheck(false)
    }, INITIAL_UPDATE_CHECK_DELAY_MS)
    const periodicTimer = setInterval(() => {
      void runUpdateCheck(true)
    }, UPDATE_RECHECK_INTERVAL_MS)
    return () => {
      clearTimeout(initialTimer)
      clearInterval(periodicTimer)
    }
  })

  function openUpdatePage() {
    if (!updateBanner) return
    browser.openURLInNewTab(updateBanner.url, true)
    updateCompact = true
  }

  const canGoBack = $derived($navigationHistoryIndex > 0)
  const canGoForward = $derived($navigationHistoryIndex < $navigationHistory?.length - 1)
  const canReload = true

  let isEditingUrl = $state(false)

  function cloneAndOpenView(offset: number, background: boolean) {
    browser.cloneAndOpenView(view, {
      historyOffset: offset,
      target: background ? 'background_tab' : 'tab'
    })
  }

  function onGoBack(e: MouseEvent) {
    if (isModKeyPressed(e) || e.button === 1) {
      cloneAndOpenView(-1, !e.shiftKey)
      return
    }

    view.webContents.goBack()
  }
  function onGoForward(e: MouseEvent) {
    if (isModKeyPressed(e)) {
      cloneAndOpenView(1, !e.shiftKey)
      return
    }

    view.webContents.goForward()
  }
  function onReload(e: MouseEvent) {
    if (isModKeyPressed(e)) {
      cloneAndOpenView(0, !e.shiftKey)
      return
    }

    view.webContents.reload(e.shiftKey)
  }

  function onGoBackAux(e: MouseEvent) {
    if (e.button === 1) {
      cloneAndOpenView(-1, !e.shiftKey)
    }
  }

  function onGoForwardAux(e: MouseEvent) {
    if (e.button === 1) {
      cloneAndOpenView(1, !e.shiftKey)
    }
  }

  function onReloadAux(e: MouseEvent) {
    if (e.button === 1) {
      cloneAndOpenView(0, !e.shiftKey)
    }
  }

  // Kenar çubuğunu ana sayfada açar; AppSidebar orada Marks haftalık ajandasını gösterir.
  const feedcrumbSidebarUrl = $derived(viewManager.activeSidebarView?.url ?? writable(''))
  const feedcrumbSidebarTitle = $derived(viewManager.activeSidebarView?.title ?? writable(''))
  const feedcrumbOpen = $derived(
    Boolean(viewManager.sidebarViewOpen && isFeedcrumbUrl($feedcrumbSidebarUrl))
  )
  const feedcrumbUnread = $derived(
    readFeedcrumbUnreadCount($feedcrumbSidebarUrl, $feedcrumbSidebarTitle)
  )
  const feedcrumbBadgeLabel = $derived(
    feedcrumbUnread !== null && feedcrumbUnread > 0
      ? L(
          `${feedcrumbUnread} okunmamış${feedcrumbOpen ? '' : ' (son bilinen)'}`,
          `${feedcrumbUnread} unread${feedcrumbOpen ? '' : ' (last known)'}`
        )
      : ''
  )
  const feedcrumbTooltip = $derived(
    feedcrumbBadgeLabel
      ? `Feedcrumb — ${feedcrumbBadgeLabel}`
      : L('Feedcrumb — Okuyucu', 'Feedcrumb — Reader')
  )
  let feedcrumbBrandUrl = $state(feedcrumbLogoUrl(Date.now()))
  let feedcrumbBrandFailed = $state(false)
  onMount(() => {
    if (readonlyLocation) return
    // Refresh only the public brand asset. Never poll or scrape account data.
    const refresh = () => {
      feedcrumbBrandUrl = feedcrumbLogoUrl(Date.now())
      feedcrumbBrandFailed = false
    }
    const timer = setInterval(refresh, 60 * 60 * 1000)
    return () => clearInterval(timer)
  })
  const githubSidebarUrl = $derived(viewManager.activeSidebarView?.url ?? writable(''))
  const githubOpen = $derived(
    Boolean(viewManager.sidebarViewOpen && isGitHubUrl($githubSidebarUrl))
  )
  const nitoOpen = $derived(
    Boolean(viewManager.sidebarViewOpen && isNitoPanelUrl($githubSidebarUrl))
  )
  const marksWritingsOpen = $derived(
    Boolean(viewManager.sidebarViewOpen && isMarksWritingsUrl($githubSidebarUrl))
  )
  let githubLogoFailed = $state(false)
  function handleOpenGitHub() {
    if (githubOpen) viewManager.setSidebarState({ open: false })
    else void browser.navigateToUrl(GITHUB_VIEWS[0].url, { target: 'sidebar' })
  }

  function handleOpenFeedcrumb() {
    if (feedcrumbOpen) viewManager.setSidebarState({ open: false })
    else void browser.navigateToUrl(FEEDCRUMB_READER, { target: 'sidebar' })
  }

  function handleOpenNito() {
    if (nitoOpen) viewManager.setSidebarState({ open: false })
    else void browser.navigateToUrl(NITO_PANEL_URL, { target: 'sidebar' })
  }

  function handleOpenMarksWritings() {
    if (marksWritingsOpen) viewManager.setSidebarState({ open: false })
    else void browser.navigateToUrl(MARKS_WRITINGS_URL, { target: 'sidebar' })
  }

  function handleOpenAgenda() {
    browser.navigateToUrl('surf://surf/notebook', { target: 'sidebar' })
  }

  function handleOpenCustomShortcut(url: string, target: 'sidebar' | 'tab', forceTab = false) {
    if (forceTab || target === 'tab') {
      browser.openURLInNewTab(url, true)
      return
    }
    if (viewManager.sidebarViewOpen && $githubSidebarUrl === url) {
      viewManager.setSidebarState({ open: false })
    } else {
      void browser.navigateToUrl(url, { target: 'sidebar' })
    }
  }

  function shortcutInitial(name: string): string {
    return (name.trim().slice(0, 2) || '?').toUpperCase()
  }
</script>

<nav
  class:grey={[ViewType.Notebook, ViewType.NotebookHome].includes($activeViewType)}
  class:roundLeftCorner
  class:roundRightCorner
  class="navbar"
>
  {@render leftChildren?.()}

  {#if !hideNotebookSidebar && [ViewType.Notebook, ViewType.NotebookHome].includes($activeViewType)}
    <NavigationBarGroup slim>
      <Button
        size="md"
        square
        title={L('Yer imlerini göster/gizle', 'Toggle bookmarks')}
        aria-label={L('Yer imlerini göster/gizle', 'Toggle bookmarks')}
        aria-pressed={notebookSidebarOpen}
        onclick={toggleNotebookSidebar}
      >
        <Icon name="folder.open" size="1.2em" />
      </Button>
    </NavigationBarGroup>
  {:else if !hideNotebookSidebar && $activeViewType === ViewType.Resource}
    <ResourceLoader resource={$activeViewTypeData?.id} lazy={false}>
      {#snippet children(resource: Resource)}
        {#if resource.type !== ResourceTypes.PDF}
          <NavigationBarGroup slim>
            <Button
              size="md"
              square
              title={L('Yer imlerini göster/gizle', 'Toggle bookmarks')}
              aria-label={L('Yer imlerini göster/gizle', 'Toggle bookmarks')}
              aria-pressed={notebookSidebarOpen}
              onclick={toggleNotebookSidebar}
            >
              <Icon name="folder.open" size="1.2em" />
            </Button>
          </NavigationBarGroup>
        {/if}
      {/snippet}
    </ResourceLoader>
  {/if}

  {#if !hideNavigationControls}
    <NavigationBarGroup>
      <NavigationBarGroup slim>
        <Button size="md" square onclick={onGoBack} onauxclick={onGoBackAux} disabled={!canGoBack}>
          <Icon name="arrow.left" size="1.2em" />
        </Button>
        <Button
          size="md"
          square
          onclick={onGoForward}
          onauxclick={onGoForwardAux}
          disabled={!canGoForward}
        >
          <Icon name="arrow.right" size="1.2em" />
        </Button>
      </NavigationBarGroup>
      <Button size="md" square onclick={onReload} onauxclick={onReloadAux} disabled={!canReload}>
        <Icon name="reload" size="1.085em" />
      </Button>
    </NavigationBarGroup>
  {/if}

  <NavigationBarGroup fullWidth={!centeredBreadcrumbs} shrink>
    <BreadcrumbItems {view} />
    <LocationBar {view} readonly={readonlyLocation} bind:isEditingUrl />
    {#if showZoomBadge}
      <button
        type="button"
        class="zoom-pill"
        data-zoom-pill
        title={L('Yakınlaştırmayı sıfırla (Ctrl+0)', 'Reset zoom (Ctrl+0)')}
        aria-label={L(
          `Yakınlaştırma %${zoomPercent}, sıfırlamak için tıkla`,
          `Zoom ${zoomPercent}%, click to reset`
        )}
        onclick={resetPageZoom}
      >
        {L(`%${zoomPercent}`, `${zoomPercent}%`)}
      </button>
    {/if}
    {#if isWebPageUrl}
      <button
        type="button"
        class="nav-tool-btn"
        class:muted={!adblockGloballyEnabled || isSiteAdblockExempt}
        class:insecure={!isHttpsPage}
        data-site-shield
        title={L(
          `${shieldTooltip} · Site bilgisi, yakınlaştırma ve izinler`,
          `${shieldTooltip} · Site info, zoom, and permissions`
        )}
        aria-label={L('Site bilgisi, koruma ve izinler', 'Site info, protection, and permissions')}
        aria-expanded={siteInfoOpen}
        onclick={openSiteInfoPopover}
      >
        <Icon
          name={!adblockGloballyEnabled || isSiteAdblockExempt ? 'adblockoff' : 'adblockon'}
          size="15"
        />
      </button>
      {#if isHttpsPage && deskConfig.toolbar_password_vault}
        <button
          type="button"
          class="nav-tool-btn"
          data-password-vault-btn
          title={L(
            'Şifre Kasası ve Otomatik Doldurma (Ctrl+Shift+L)',
            'Password Vault and Autofill (Ctrl+Shift+L)'
          )}
          aria-label={L('Şifre Kasası ve Otomatik Doldurma', 'Password Vault and Autofill')}
          onclick={openPasswordAutofillModal}
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <circle cx="7.5" cy="15.5" r="5.5" />
            <path d="m21 2-9.6 9.6" />
            <path d="m15.5 7.5 3 3L22 7l-3-3" />
          </svg>
        </button>
      {/if}
      {#if deskConfig.toolbar_reader_mode}
        <button
          type="button"
          class="nav-tool-btn"
          data-reader-mode-btn
          title={L('Okuyucu Modu (Alt+R)', 'Reader Mode (Alt+R)')}
          aria-label={L('Okuyucu Modunu aç veya kapat', 'Toggle Reader Mode')}
          onclick={toggleReaderMode}
        >
          <Icon name="book" size="15" />
        </button>
      {/if}
      {#if deskConfig.toolbar_screenshot}
        <button
          type="button"
          class="nav-tool-btn"
          data-screenshot-btn
          title={L(
            'Ekran Görüntüsü Al — Görünür Alan / Tüm Sayfa (Ctrl+Shift+1)',
            'Take Screenshot — Visible Area / Full Page (Ctrl+Shift+1)'
          )}
          aria-label={L('Ekran Görüntüsü Al', 'Take Screenshot')}
          onclick={openScreenshotModal}
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path
              d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"
            />
            <circle cx="12" cy="13" r="4" />
          </svg>
        </button>
      {/if}
    {/if}
    {#if updateBanner && !updateCompact}
      <div class="update-pill" data-update-pill>
        <button
          type="button"
          class="update-pill-link"
          title={formatUpdateTooltip(updateBanner)}
          aria-label={formatUpdateTooltip(updateBanner)}
          onclick={openUpdatePage}
        >
          <span class="update-dot" aria-hidden="true"></span>
          <svg
            class="update-icon"
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.1"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9.5" />
            <path d="M12 16V8.5" />
            <path d="M8.5 11.5 12 8l3.5 3.5" />
          </svg>
          <span class="update-pill-label">{L('Güncelle', 'Update')} · {updateBanner.latest}</span>
        </button>
        <button
          type="button"
          class="update-pill-close"
          title={L('Simgeye küçült', 'Minimize to icon')}
          aria-label={L(
            'Güncelleme bildirimini simgeye küçült',
            'Minimize update notification to icon'
          )}
          onclick={() => (updateCompact = true)}
        >
          ×
        </button>
      </div>
    {:else if updateBanner}
      <button
        type="button"
        class="update-dot-btn"
        data-update-pill
        data-update-compact
        title={formatUpdateTooltip(updateBanner)}
        aria-label={formatUpdateTooltip(updateBanner)}
        onclick={openUpdatePage}
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2.1"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9.5" />
          <path d="M12 16V8.5" />
          <path d="M8.5 11.5 12 8l3.5 3.5" />
        </svg>
        <span class="update-dot-badge" aria-hidden="true"></span>
      </button>
    {/if}
    <DownloadsIndicator />

    {#if $activeViewType === ViewType.Resource}
      {#key $activeViewTypeData?.id}
        <ResourceLoader resource={$activeViewTypeData?.id}>
          {#snippet children(resource: Resource)}
            <ResourceMenu {resource} {tab} {view} />
          {/snippet}
        </ResourceLoader>
      {/key}
    {:else if $activeViewType === ViewType.Page && $extractedResourceId && $resourceCreatedByUser}
      {#key $extractedResourceId}
        <ResourceLoader resource={$extractedResourceId}>
          {#snippet children(resource: Resource)}
            <ResourceMenu {resource} {tab} {view} />
          {/snippet}
        </ResourceLoader>
      {/key}
    {:else}
      {#key $activeLocation}
        <ResourceMenu {tab} {view} />
      {/key}
    {/if}

    {#if siteInfoOpen && isWebPageUrl}
      <Overlay
        bounds={siteInfoBounds}
        autofocus={false}
        dismissOnWindowClick={true}
        onDismiss={() => (siteInfoOpen = false)}
      >
        <div class="site-info-card" data-site-info-panel>
          <div class="site-info-head">
            <span class="site-info-badge" class:insecure={!isHttpsPage}>
              {isHttpsPage
                ? L('HTTPS Güvenli', 'HTTPS Secure')
                : L('HTTP Şifresiz', 'HTTP Unencrypted')}
            </span>
            <strong class="site-info-host">{activePageHost}</strong>
          </div>

          <div class="site-info-row">
            <span>{L('Reklam engelleme', 'Ad blocking')}</span>
            <button
              type="button"
              class="site-info-btn"
              disabled={!canToggleSiteAdblock}
              onclick={() => {
                void toggleSiteAdblockShield()
                siteInfoOpen = false
              }}
            >
              {isSiteAdblockExempt
                ? L('Aç', 'Enable')
                : L('Bu sitede duraklat', 'Pause on this site')}
            </button>
          </div>

          {#if canToggleSiteAdblock}
            <div class="site-info-row site-recovery-row" data-site-broken-recovery>
              <button
                type="button"
                class="site-info-btn recovery"
                onclick={() => void handleBrokenSiteRecovery()}
              >
                {isSiteAdblockExempt
                  ? L('Kalkanı geri aç ve yenile', 'Restore shield & reload')
                  : L(
                      'Bu site bozuk mu? Korumayı kapat ve yenile',
                      'Site looks broken? Pause shield & reload'
                    )}
              </button>
            </div>
          {/if}

          <div class="site-info-row">
            <span>{L('Yakınlaştırma (kalıcı)', 'Zoom (persistent)')}</span>
            <div class="site-zoom-controls">
              <button type="button" class="site-info-btn" onclick={() => stepSiteZoom(-0.1)}>
                −
              </button>
              <button
                type="button"
                class="site-info-btn"
                title={L('Sıfırla (%100)', 'Reset (100%)')}
                onclick={resetPageZoom}
              >
                {L(`%${zoomPercent}`, `${zoomPercent}%`)}
              </button>
              <button type="button" class="site-info-btn" onclick={() => stepSiteZoom(0.1)}>
                +
              </button>
            </div>
          </div>

          {#if activeSleepHost}
            <div class="site-info-row">
              <span>{L('Sekme uyutma', 'Tab sleeping')}</span>
              <button type="button" class="site-info-btn" onclick={toggleSiteNeverSleep}>
                {isSiteSleepExempt
                  ? L('Hiç uyutulmaz', 'Never sleeps')
                  : L('Hiç uyutma', 'Never sleep')}
              </button>
            </div>
          {/if}

          {#if sitePermissionsList.length > 0}
            <div class="site-info-perms">
              <span class="site-info-subhead">{L('Site izinleri', 'Site permissions')}</span>
              {#each sitePermissionsList as perm (`${perm.sessionId}:${perm.permission}`)}
                <div class="site-info-row">
                  <span>
                    {perm.permission} ({perm.allowed
                      ? L('İzinli', 'Allowed')
                      : L('Engelli', 'Blocked')})
                  </span>
                  <button
                    type="button"
                    class="site-info-btn"
                    onclick={() => void revokeOriginPermission(perm)}
                  >
                    {L('Sıfırla', 'Reset')}
                  </button>
                </div>
              {/each}
            </div>
          {/if}

          <div class="site-info-footer">
            <button
              type="button"
              class="site-info-btn danger"
              disabled={clearingSiteData}
              onclick={() => void handleClearCurrentSiteData()}
            >
              {clearingSiteData
                ? L('Temizleniyor…', 'Clearing…')
                : L('Bu sitenin çerez ve verilerini sil', 'Clear cookies and data for this site')}
            </button>
            {#if siteDataFeedback}
              <p class="site-info-feedback">{siteDataFeedback}</p>
            {/if}
          </div>
        </div>
      </Overlay>
    {/if}

    {#if deskConfig.toolbar_bookmarks_save}
      {#if $activeViewType === ViewType.Page}
        {#key $extractedResourceId}
          <SaveState {view} />
        {/key}
      {:else if $activeViewType === ViewType.Resource}
        <ResourceLoader resource={$activeViewTypeData?.id}>
          {#snippet children(resource: Resource)}
            {#if resource && [ResourceTypes.DOCUMENT_SPACE_NOTE, ResourceTypes.PDF].includes(resource.type)}
              {#key $activeViewTypeData.id}
                <SaveState {view} />
              {/key}
            {/if}
          {/snippet}
        </ResourceLoader>
      {/if}
    {/if}

    {#if !readonlyLocation}
      {#if deskConfig.toolbar_nito}
        <button
          type="button"
          class="feedcrumb-tool nito-tool"
          data-nito-sidebar
          class:active={nitoOpen}
          aria-pressed={nitoOpen}
          title={L('Surf’e sor', 'Ask Surf')}
          aria-label={L('Surf’e sor — sağ paneli aç veya kapat', 'Ask Surf — toggle right panel')}
          onclick={handleOpenNito}
        >
          <svg
            viewBox="0 0 24 24"
            width="17"
            height="17"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linejoin="round"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <path d="M12 3l2.6 6.4L21 12l-6.4 2.6L12 21l-2.6-6.4L3 12l6.4-2.6L12 3z" />
          </svg>
          <span>{L('Sor', 'Ask')}</span>
        </button>
      {/if}
      {#if deskConfig.toolbar_github}
        <button
          type="button"
          class="feedcrumb-tool"
          data-github-sidebar
          class:active={githubOpen}
          aria-pressed={githubOpen}
          title={L('GitHub — PR ve bildirimler', 'GitHub — PRs & notifications')}
          aria-label={L('GitHub sağ panelini aç veya kapat', 'Toggle GitHub right panel')}
          onclick={handleOpenGitHub}
        >
          {#if !githubLogoFailed}
            <img
              class="github-brand-mark"
              src="https://github.com/favicon.ico"
              alt=""
              width="18"
              height="18"
              referrerpolicy="no-referrer"
              draggable="false"
              onerror={() => (githubLogoFailed = true)}
            />
          {:else}
            <span class="feedcrumb-brand-fallback" aria-hidden="true">GH</span>
          {/if}
        </button>
      {/if}
      {#if deskConfig.toolbar_feedcrumb}
        <button
          type="button"
          class="feedcrumb-tool"
          data-feedcrumb-sidebar
          class:active={feedcrumbOpen}
          aria-pressed={feedcrumbOpen}
          title={feedcrumbTooltip}
          aria-label={L(
            `${feedcrumbTooltip} — sağ paneli aç veya kapat`,
            `${feedcrumbTooltip} — toggle right panel`
          )}
          onclick={handleOpenFeedcrumb}
        >
          {#if !feedcrumbBrandFailed}
            <img
              class="feedcrumb-brand-mark"
              src={feedcrumbBrandUrl}
              alt=""
              width="18"
              height="18"
              referrerpolicy="no-referrer"
              draggable="false"
              onerror={() => (feedcrumbBrandFailed = true)}
            />
          {:else}
            <span class="feedcrumb-brand-fallback" aria-hidden="true">F</span>
          {/if}
          {#if feedcrumbUnread !== null && feedcrumbUnread > 0}
            <span class="feedcrumb-unread" class:stale={!feedcrumbOpen} aria-hidden="true">
              {feedcrumbUnread > 999 ? '999+' : feedcrumbUnread}
            </span>
          {/if}
        </button>
      {/if}
      {#if deskConfig.toolbar_marks_writings}
        <button
          type="button"
          class="feedcrumb-tool"
          data-marks-writings-sidebar
          class:active={marksWritingsOpen}
          aria-pressed={marksWritingsOpen}
          title={L(
            'Marks Yeni Yazı — Yeni yazı editörünü kenar çubuğunda aç',
            'Marks New Post — Open new post editor in sidebar'
          )}
          aria-label={L(
            'Marks Yeni Yazı sağ panelini aç veya kapat',
            'Toggle Marks New Post right panel'
          )}
          onclick={handleOpenMarksWritings}
        >
          <svg
            viewBox="0 0 24 24"
            width="17"
            height="17"
            fill="none"
            stroke="currentColor"
            stroke-width="1.85"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M20.24 12.24a6 6 0 0 0-8.49-8.49L5 10.5V19h8.5z" />
            <line x1="16" y1="8" x2="2" y2="22" />
            <line x1="17.5" y1="15" x2="9" y2="15" />
          </svg>
        </button>
      {/if}
      {#each deskConfig.custom_shortcuts as sc (sc.id)}
        <button
          type="button"
          class="feedcrumb-tool custom-toolbar-shortcut"
          data-custom-shortcut-id={sc.id}
          class:active={sc.target === 'sidebar' &&
            viewManager.sidebarViewOpen &&
            $githubSidebarUrl === sc.url}
          title={`${sc.name} (${sc.target === 'sidebar' ? L('sağ panel', 'right panel') : L('yeni sekme', 'new tab')})`}
          aria-label={L(`${sc.name} kısayolunu aç`, `Open ${sc.name} shortcut`)}
          onclick={(e) => handleOpenCustomShortcut(sc.url, sc.target, e.ctrlKey || e.metaKey)}
        >
          <span class="custom-shortcut-badge" aria-hidden="true">{shortcutInitial(sc.name)}</span>
        </button>
      {/each}
      {#if deskConfig.toolbar_extensions}
        <ExtensionsToolbar currentUrl={$activeLocation ?? ''} />
      {/if}
    {/if}
    {#if !viewManager.sidebarViewOpen && deskConfig.toolbar_agenda}
      <Button
        size="md"
        class="nitorel-agenda"
        onclick={handleOpenAgenda}
        style="padding-block: 6px;padding-inline: 8px;"
      >
        <Icon name="list-check" size="1.1rem" />
        <span>{L('Ajanda', 'Agenda')}</span>
      </Button>
    {/if}
  </NavigationBarGroup>

  <!--{#if false && !hideSearch}
    <NavigationBarGroup
      style={![ViewType.Notebook, ViewType.NotebookHome].includes($activeViewType)
        ? 'margin-left: -0.5rem'
        : ''}
    >
      <SearchInput
        placeholder="Search sources"
        collapsed={![ViewType.Notebook, ViewType.NotebookHome].includes($activeViewType)}
        {onsearchinput}
      />
    </NavigationBarGroup>
  {/if}-->

  {@render rightChildren?.()}
</nav>

<style lang="scss">
  .feedcrumb-brand-mark {
    display: block;
    width: 18px;
    height: 18px;
    object-fit: contain;
    border-radius: 4px;
  }
  .feedcrumb-brand-fallback {
    width: 18px;
    height: 18px;
    display: grid;
    place-items: center;
    font-weight: 700;
  }
  .custom-shortcut-badge {
    min-width: 19px;
    height: 19px;
    padding: 0 3px;
    border-radius: 5px;
    display: inline-grid;
    place-items: center;
    font-size: 10px;
    font-weight: 700;
    background: light-dark(rgba(27, 23, 18, 0.1), rgba(244, 238, 227, 0.14));
  }
  .feedcrumb-unread {
    font-size: 10px;
    line-height: 15px;
    min-width: 16px;
    padding: 0 3px;
    border-radius: 6px;
    background: light-dark(#272421, #f4e9d7);
    color: light-dark(#fff, #272421);
    font-variant-numeric: tabular-nums;
    text-align: center;
    &.stale {
      background: light-dark(#746b60, #a89b8b);
      color: light-dark(#fff, #1b1712);
    }
  }
  .github-brand-mark {
    display: block;
    width: 18px;
    height: 18px;
    object-fit: contain;
    border-radius: 4px;
    background: #fff;
  }
  .feedcrumb-tool {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    min-width: 28px;
    height: 28px;
    padding: 0 4px;
    gap: 3px;
    border: 1px solid transparent;
    border-radius: 7px;
    background: transparent;
    color: inherit;
    cursor: pointer;
    app-region: no-drag;
    &:hover,
    &.active {
      background: light-dark(#c9853e22, #d4924d33);
    }
    &.active {
      color: light-dark(#82521c, #f4c892);
    }
    &:focus-visible {
      outline: 2px solid #c9853e;
      outline-offset: -2px;
    }
  }

  .nito-tool {
    padding-inline: 6px;
    font-size: 12px;
    font-weight: 600;
    white-space: nowrap;
  }

  nav {
    padding: 0.3rem 0.75rem;
    padding-left: 0.35rem;
    padding-right: 0.35rem;
    background: light-dark(var(--app-background), var(--app-background-dark));
    color: light-dark(var(--on-app-background), var(--on-app-background-dark));

    background: light-dark(#f7f2e8, #1b1712);
    border-top-left-radius: 1rem;
    border-top-right-radius: 1rem;

    //border-top: 1px solid var(--border-color);
    //border-left: 1px solid var(--border-color);
    //border-right: 1px solid var(--border-color);
    margin-inline: 0px;

    //&.roundRightCorner {
    //  border-top-right-radius: 1rem;
    //}
    //&.roundLeftCorner {
    //  border-top-left-radius: 1rem;
    //}

    border: 0.5px solid light-dark(#fff, rgba(94, 90, 83, 0.3));
    background: radial-gradient(
      290.88% 100% at 50% 0%,
      light-dark(rgba(247, 242, 232, 0.96), rgba(29, 25, 20, 0.92)) 0%,
      light-dark(rgba(255, 255, 255, 1), rgba(29, 25, 20, 1)) 100%
    );

    box-shadow:
      0 -0.5px 1px 0 light-dark(#ffffff1f, rgba(94, 90, 83, 0.12)) inset,
      0 1px 1px 0 light-dark(#fff, rgba(94, 90, 83, 0.2)) inset,
      0 -3px 1px 0 light-dark(rgba(27, 23, 18, 0.025), rgba(27, 23, 18, 0.15)),
      0 -2px 1px 0 light-dark(rgba(27, 23, 18, 0.01), rgba(27, 23, 18, 0.08)),
      0 -1px 1px 0 light-dark(rgba(27, 23, 18, 0.03), rgba(27, 23, 18, 0.12));

    display: flex;
    gap: 0.5rem;
    align-items: center;
    justify-content: space-between;
    /* Lets the bar's buttons (Ajanda, Marks'a ekle, sync) collapse to icons when narrow. */
    container: navbar / inline-size;

    transition: background 123ms ease-out;

    &.grey {
      background: radial-gradient(
        290.88% 100% at 50% 0%,
        light-dark(rgba(247, 242, 232, 0.96), rgba(29, 25, 20, 0.92)) 0%,
        light-dark(rgba(235, 230, 221, 1), rgba(29, 25, 20, 1)) 100%
      );

      box-shadow:
        0 -0.5px 1px 0 light-dark(rgba(235, 230, 221, 1), rgba(94, 90, 83, 0.2)) inset,
        0 0px 1px 0 light-dark(#fff, rgba(94, 90, 83, 0.15)) inset,
        0 -3px 1px 0 light-dark(rgba(27, 23, 18, 0.025), rgba(27, 23, 18, 0.15)),
        0 -2px 1px 0 light-dark(rgba(27, 23, 18, 0.01), rgba(27, 23, 18, 0.08)),
        0 -1px 1px 0 light-dark(rgba(27, 23, 18, 0.03), rgba(27, 23, 18, 0.12));
    }

    .group {
      display: flex;
      align-items: center;

      // Smol trick to make the back & forwards buttons visually more balanced
      &.slim {
        :global([data-button-root]:first-child) {
          margin-right: -1.5px;
        }
        :global([data-button-root]:last-child) {
          margin-left: -1.5px;
        }
      }
    }

    &.navbar {
      height: 42px;
    }

    @container navbar (max-width: 860px) {
      .nito-tool span,
      :global(.nitorel-agenda span) {
        display: none;
      }
    }

    @container navbar (max-width: 520px) {
      gap: 0.25rem;

      :global(.breadcrumb:not(.location-bar)) {
        display: none;
      }
    }

    @container navbar (max-width: 440px) {
      .nav-tool-btn[data-reader-mode-btn],
      .nav-tool-btn[data-screenshot-btn] {
        display: none;
      }
    }

    .breadcrumbs {
      width: 100%;
      height: 100%;
      flex-shrink: 1;
    }
    .search {
      flex: 1;
    }

    .zoom-pill {
      flex-shrink: 0;
      height: 24px;
      padding: 0 8px;
      border-radius: 999px;
      border: 1px solid light-dark(rgba(27, 23, 18, 0.14), rgba(239, 228, 207, 0.18));
      background: light-dark(rgba(255, 253, 248, 0.9), rgba(45, 41, 35, 0.9));
      color: light-dark(#3b352d, #efe4cf);
      font-size: 11.5px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      cursor: pointer;
      app-region: no-drag;
      transition:
        background-color 110ms ease,
        border-color 110ms ease;

      &:hover {
        border-color: light-dark(#e07a3f, #f09559);
        background: light-dark(#fffdf9, rgba(58, 51, 43, 0.96));
      }
    }

    .nav-tool-btn {
      flex-shrink: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 26px;
      height: 26px;
      padding: 0;
      border-radius: 7px;
      border: 1px solid transparent;
      background: transparent;
      color: inherit;
      opacity: 0.78;
      cursor: pointer;
      app-region: no-drag;

      &:hover {
        opacity: 1;
        background: light-dark(rgba(27, 23, 18, 0.07), rgba(255, 255, 255, 0.1));
      }

      &.muted {
        opacity: 0.45;
      }

      &.insecure {
        color: #d97706;
        opacity: 0.95;
      }
    }

    @container navbar (max-width: 680px) {
      .update-pill {
        padding: 0 6px;
      }

      .update-pill-label,
      .update-pill-close {
        display: none;
      }
    }

    .update-pill {
      flex-shrink: 0;
      display: inline-flex;
      align-items: center;
      gap: 3px;
      height: 25px;
      padding: 0 5px 0 8px;
      border-radius: 999px;
      background: light-dark(#f6d3a4, rgba(224, 138, 62, 0.24));
      border: 1px solid light-dark(rgba(162, 86, 20, 0.36), rgba(246, 193, 128, 0.48));
      color: light-dark(#5b2d07, #fbd5a5);
      font-size: 11.5px;
      font-weight: 650;
      box-shadow: 0 1px 2px light-dark(rgba(91, 45, 7, 0.1), rgba(0, 0, 0, 0.28));
      app-region: no-drag;
      transition:
        background-color 120ms ease,
        border-color 120ms ease;

      &:hover {
        background: light-dark(#f2c48d, rgba(224, 138, 62, 0.34));
        border-color: light-dark(rgba(162, 86, 20, 0.55), rgba(246, 193, 128, 0.72));
      }
    }

    .update-pill-link,
    .update-pill-close {
      border: none;
      background: transparent;
      color: inherit;
      font: inherit;
      padding: 0 2px;
      cursor: pointer;
    }

    .update-pill-link {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      white-space: nowrap;
    }

    .update-icon {
      flex-shrink: 0;
      display: block;
    }

    .update-dot {
      width: 6px;
      height: 6px;
      border-radius: 999px;
      flex-shrink: 0;
      background: light-dark(#d95d1e, #ffb464);
      box-shadow: 0 0 0 2px light-dark(rgba(217, 93, 30, 0.22), rgba(255, 180, 100, 0.24));
      animation: surfUpdatePulse 2.4s ease-in-out infinite;
    }

    .update-pill-close {
      font-size: 13px;
      line-height: 1;
      opacity: 0.72;

      &:hover {
        opacity: 1;
      }
    }

    .update-dot-btn {
      position: relative;
      flex-shrink: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 26px;
      height: 26px;
      padding: 0;
      border-radius: 8px;
      border: 1px solid light-dark(rgba(162, 86, 20, 0.34), rgba(246, 193, 128, 0.44));
      background: light-dark(rgba(246, 211, 164, 0.7), rgba(224, 138, 62, 0.2));
      color: light-dark(#7a3c09, #fbd5a5);
      cursor: pointer;
      app-region: no-drag;
      transition:
        background-color 120ms ease,
        border-color 120ms ease;

      &:hover {
        background: light-dark(#f2c48d, rgba(224, 138, 62, 0.32));
        border-color: light-dark(rgba(162, 86, 20, 0.56), rgba(246, 193, 128, 0.7));
      }
    }

    .update-dot-badge {
      position: absolute;
      top: 2px;
      right: 2px;
      width: 7px;
      height: 7px;
      border-radius: 999px;
      background: light-dark(#d95d1e, #ffb464);
      border: 1.5px solid light-dark(#fffdf9, #25201a);
      animation: surfUpdatePulse 2.4s ease-in-out infinite;
    }

    @keyframes surfUpdatePulse {
      0%,
      100% {
        transform: scale(1);
        opacity: 1;
      }
      50% {
        transform: scale(1.18);
        opacity: 0.76;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .update-dot,
      .update-dot-badge {
        animation: none;
      }
    }
  }

  .site-info-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px;
    border-radius: 12px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.18), rgba(244, 238, 227, 0.2));
    background: light-dark(#fffdf8, #221e1a);
    color: light-dark(#1b1712, #f4eee3);
    box-shadow: 0 12px 28px light-dark(rgba(27, 23, 18, 0.18), rgba(0, 0, 0, 0.5));
    font-family: 'Inter', system-ui, sans-serif;
    font-size: 12.5px;
    width: 100%;
    box-sizing: border-box;
  }

  .site-info-head {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding-bottom: 8px;
    border-bottom: 1px dashed light-dark(rgba(27, 23, 18, 0.16), rgba(244, 238, 227, 0.16));
  }

  .site-info-badge {
    align-self: flex-start;
    font-size: 11px;
    font-weight: 700;
    padding: 2px 8px;
    border-radius: 999px;
    background: light-dark(#e1f6ec, rgba(134, 216, 176, 0.18));
    color: light-dark(#1e6c4b, #86d8b0);

    &.insecure {
      background: light-dark(#fce6e8, rgba(240, 169, 176, 0.2));
      color: light-dark(#9c3d48, #f0a9b0);
    }
  }

  .site-info-host {
    font-size: 13px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .site-info-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .site-zoom-controls {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .site-info-btn {
    padding: 4px 8px;
    border-radius: 7px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.18), rgba(244, 238, 227, 0.2));
    background: light-dark(#faf3e5, #2b261f);
    color: inherit;
    font: inherit;
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;

    &:hover:not(:disabled) {
      background: light-dark(#f2e4ce, #383127);
    }

    &:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }

    &.danger {
      width: 100%;
      border-color: light-dark(rgba(156, 61, 72, 0.35), rgba(240, 169, 176, 0.35));
      color: light-dark(#9c3d48, #f0a9b0);
    }

    &.recovery {
      width: 100%;
      text-align: center;
      border-color: light-dark(rgba(180, 110, 32, 0.45), rgba(242, 196, 141, 0.42));
      background: light-dark(#fdf1df, #352a1e);
      color: light-dark(#7a4510, #f5cf9c);
    }
  }

  .site-info-perms {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-top: 6px;
    border-top: 1px dashed light-dark(rgba(27, 23, 18, 0.14), rgba(244, 238, 227, 0.14));
  }

  .site-info-subhead {
    font-size: 11px;
    font-weight: 700;
    opacity: 0.65;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .site-info-footer {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-top: 6px;
    border-top: 1px dashed light-dark(rgba(27, 23, 18, 0.14), rgba(244, 238, 227, 0.14));
  }

  .site-info-feedback {
    margin: 0;
    font-size: 11.5px;
    opacity: 0.78;
  }
</style>
