<script lang="ts">
  import { onMount } from 'svelte'
  import { writable } from 'svelte/store'
  import { Icon } from '@deta/icons'
  import { isMac } from '@deta/utils'
  import { BUILT_IN_SEARCH_BANGS, SEARCH_ENGINES } from '@deta/utils/browser'
  import { type SettingsWindowTab, type UserSettings } from '@deta/types'
  import { prepareContextMenu } from '@deta/ui'

  import appIcon from '../assets/icon.png'
  import NitorelSettings from './components/NitorelSettings.svelte'
  import PasswordsAndMigrationSettings from './components/PasswordsAndMigrationSettings.svelte'
  import ChromeExtensionsSettings from './components/ChromeExtensionsSettings.svelte'

  type License = { name: string; version: string; license: string; text: string }

  const REPO_URL = 'https://github.com/ahmetcanal/nitorel-surf'
  const SITE_URL = 'https://nitorel.surf'
  const SUPPORT_URL = 'https://nitorel.surf/destek'

  const SEARCH_ENGINE_KEYS = ['google', 'duckduckgo', 'ecosia', 'brave', 'perplexity', 'kagi']
  const searchEngines = SEARCH_ENGINE_KEYS.map((key) =>
    SEARCH_ENGINES.find((e) => e.key === key)
  ).filter(Boolean)
  const engineLabel = (key: string) =>
    key === 'duckduckgo' ? 'DuckDuckGo' : key.charAt(0).toUpperCase() + key.slice(1)

  let version = ''
  let settings: UserSettings | undefined
  let isDarkMode = false

  type UpdateInfo = {
    available: boolean
    current: string
    latest: string
    url: string
    notes: string
    channel?: 'pacman' | 'windows-installer' | 'manual'
    installHint?: string
    sha256?: string
  }

  let updateStatus: UpdateInfo | null = null
  let checkingUpdate = false
  let updateChecked = false
  let downloadingWinUpdate = false
  let winUpdateStatus = ''
  let winUpdateError = ''

  const handleDownloadWindowsUpdate = async () => {
    if (downloadingWinUpdate) return
    downloadingWinUpdate = true
    winUpdateStatus = 'Windows kurucusu indiriliyor ve SHA-256 doğrulaması yapılıyor…'
    winUpdateError = ''
    try {
      const res = await window.api.downloadWindowsUpdate?.()
      if (res?.ok) {
        winUpdateStatus = `Doğrulandı (SHA-256) ve İndirilenler klasörüne kaydedildi: ${res.filePath}`
      } else {
        winUpdateStatus = ''
        winUpdateError = res?.error || 'Windows kurucusu indirilemedi.'
      }
    } catch (err) {
      winUpdateStatus = ''
      winUpdateError = err instanceof Error ? err.message : 'Windows kurucusu indirilemedi.'
    } finally {
      downloadingWinUpdate = false
    }
  }

  const checkUpdates = async (force = false) => {
    if (checkingUpdate) return
    checkingUpdate = true
    try {
      const res = await window.api.checkForSurfUpdate?.(force)
      if (res) {
        updateStatus = res
        if (res.current) version = res.current
        updateChecked = true
      }
    } catch {
      // keep existing status on transient network error
    } finally {
      checkingUpdate = false
    }
  }

  let showLicenses = false
  let licenses: License[] | null = null
  let licenseState: 'idle' | 'loading' | 'ready' | 'failed' = 'idle'
  let licenseQuery = ''

  const tabParam = new URLSearchParams(window.location.search).get(
    'tab'
  ) as SettingsWindowTab | null
  const activeTab = writable<'nitorel' | 'general' | 'extensions' | 'passwords' | 'privacy'>(
    tabParam === 'general'
      ? 'general'
      : tabParam === 'extensions'
        ? 'extensions'
        : tabParam === 'passwords'
          ? 'passwords'
          : tabParam === 'privacy'
            ? 'privacy'
            : 'nitorel'
  )

  const tabs = [
    { id: 'nitorel', label: 'Nitorel', icon: 'bookmark' },
    { id: 'general', label: 'Genel', icon: 'settings' },
    { id: 'extensions', label: 'Eklentiler', icon: 'puzzle' },
    { id: 'passwords', label: 'Şifreler ve Geçiş', icon: 'user' },
    { id: 'privacy', label: 'Gizlilik', icon: 'adblockon' }
  ] as const

  type StoredPermission = {
    sessionId: string
    origin: string
    permission: string
    allowed: boolean
  }

  let storedPermissions: StoredPermission[] = []
  let permissionsLoaded = false
  let clearCacheOpt = true
  let clearCookiesOpt = false
  let clearStorageOpt = false
  let clearPermsOpt = false
  let clearingData = false
  let clearStatus = ''
  let newAllowlistDomain = ''
  let allowlistError = ''
  let newSleepAllowHost = ''
  let sleepAllowError = ''

  const PERMISSION_LABELS: Record<string, string> = {
    'media:audio': 'Mikrofon',
    'media:video': 'Kamera',
    'media:audio:video': 'Kamera ve Mikrofon',
    geolocation: 'Konum',
    notifications: 'Bildirimler',
    'clipboard-read': 'Pano Okuma',
    'window-management': 'Pencere Yönetimi',
    'persistent-storage': 'Kalıcı Depolama',
    pointerLock: 'İmleç Kilidi',
    keyboardLock: 'Klavye Kilidi'
  }

  const formatPermissionLabel = (perm: string) => {
    if (perm.startsWith('openExternal:')) {
      return `Harici Uygulama (${perm.slice('openExternal:'.length)})`
    }
    return PERMISSION_LABELS[perm] ?? perm
  }

  const refreshPermissions = async () => {
    try {
      storedPermissions = (await window.api.listStoredPermissions()) ?? []
    } catch {
      storedPermissions = []
    }
    permissionsLoaded = true
  }

  const handleRevokePermission = async (item: StoredPermission) => {
    storedPermissions =
      (await window.api.revokeStoredPermission(item.sessionId, item.origin, item.permission)) ?? []
  }

  const handleClearAllPermissions = async () => {
    storedPermissions = (await window.api.clearAllStoredPermissions()) ?? []
  }

  const handleClearBrowsingData = async () => {
    if (clearingData) return
    if (!clearCacheOpt && !clearCookiesOpt && !clearStorageOpt && !clearPermsOpt) {
      clearStatus = 'Temizlemek için en az bir veri türü seç.'
      return
    }
    clearingData = true
    clearStatus = ''
    try {
      const res = await window.api.clearBrowsingData({
        cache: clearCacheOpt,
        cookies: clearCookiesOpt,
        siteStorage: clearStorageOpt,
        permissions: clearPermsOpt
      })
      if (clearPermsOpt) {
        await refreshPermissions()
      }
      clearStatus =
        res.cleared.length > 0
          ? 'Seçilen tarama verileri temizlendi.'
          : 'Temizlenecek veri bulunamadı.'
    } catch {
      clearStatus = 'Veriler temizlenirken bir hata oluştu.'
    } finally {
      clearingData = false
    }
  }

  const handleAddAllowlistDomain = async () => {
    allowlistError = ''
    const raw = newAllowlistDomain.trim()
    if (!raw) return
    const res = await window.api.setAdblockSiteExempt(raw, true)
    if (!res.host) {
      allowlistError = 'Geçerli bir alan adı gir (ör. ornek.com).'
      return
    }
    if (settings) settings.adblock_allowlist = res.allowlist
    newAllowlistDomain = ''
  }

  const handleRemoveAllowlistDomain = async (host: string) => {
    const res = await window.api.setAdblockSiteExempt(host, false)
    if (settings) settings.adblock_allowlist = res.allowlist
  }

  const setSpellcheck = (on: boolean) => {
    if (!settings) return
    settings.spellcheck_enabled = on
    save()
  }

  const setSaveToDownloads = (on: boolean) => {
    if (!settings) return
    settings.save_to_user_downloads = on
    save()
  }

  const setHttpsOnly = (on: boolean) => {
    if (!settings) return
    settings.https_only_mode = on
    save()
  }

  const setProtection = (
    key: 'https_upgrade' | 'phishing_protection' | 'strip_tracking_params',
    on: boolean
  ) => {
    if (!settings) return
    settings[key] = on
    save()
  }

  const isLinuxDesktop = navigator.userAgent.includes('Linux')
  const setUseSystemProxy = (on: boolean) => {
    if (!settings) return
    settings.use_system_proxy = on
    save()
  }

  const setAutoTogglePip = (on: boolean) => {
    if (!settings) return
    settings.auto_toggle_pip = on
    save()
  }

  const setOpenLinksInGlance = (on: boolean) => {
    if (!settings) return
    settings.open_links_in_glance = on
    save()
  }

  let newBangShortcut = ''
  let newBangName = ''
  let newBangTemplate = ''
  let bangError = ''

  let geminiConfigured = false
  let geminiModel = 'gemini-2.5-flash'
  let geminiKeyInput = ''
  let geminiBusy = false
  let geminiStatusMsg = ''
  let geminiErrorMsg = ''

  const refreshGeminiKeyStatus = async () => {
    try {
      const status = await window.api.aiSummarizeKeyStatus?.()
      if (status) {
        geminiConfigured = status.configured
        if (status.model) geminiModel = status.model
      }
    } catch {
      // quiet
    }
  }

  const handleSaveGeminiKey = async () => {
    if (geminiBusy) return
    geminiErrorMsg = ''
    geminiStatusMsg = ''
    const raw = geminiKeyInput.trim()
    if (!raw) {
      geminiErrorMsg = 'Lütfen Google AI Studio anahtarınızı yapıştırın.'
      return
    }
    geminiBusy = true
    try {
      const res = await window.api.aiSummarizeKeySave?.(raw)
      if (res?.ok) {
        geminiKeyInput = ''
        geminiConfigured = true
        geminiStatusMsg = 'Gemini API anahtarı cihazda şifreli olarak kaydedildi.'
      } else {
        geminiErrorMsg = res?.error || 'Anahtar kaydedilemedi.'
      }
    } catch {
      geminiErrorMsg = 'Anahtar kaydedilemedi.'
    } finally {
      geminiBusy = false
    }
  }

  const handleClearGeminiKey = async () => {
    if (geminiBusy) return
    geminiErrorMsg = ''
    geminiStatusMsg = ''
    geminiBusy = true
    try {
      await window.api.aiSummarizeKeyClear?.()
      geminiConfigured = false
      geminiStatusMsg = 'Gemini anahtarı kaldırıldı. Yerel hızlı özet kullanılmaya devam eder.'
    } finally {
      geminiBusy = false
    }
  }

  const handleAddCustomBang = () => {
    if (!settings) return
    bangError = ''
    const shortcut = newBangShortcut
      .trim()
      .toLowerCase()
      .replace(/^[@!]+/, '')
    const name = newBangName.trim() || shortcut.toUpperCase()
    const template = newBangTemplate.trim()
    if (!shortcut || !/^[a-z0-9_-]{1,20}$/.test(shortcut)) {
      bangError = 'Geçerli kısa ad gir (ör. doc, tr).'
      return
    }
    if (!/^https?:\/\//i.test(template) || !template.includes('%s')) {
      bangError = 'URL şablonu https:// ile başlamalı ve %s içermeli.'
      return
    }
    const existing = settings.custom_search_bangs ?? []
    settings.custom_search_bangs = [
      ...existing.filter((b) => b.shortcut !== shortcut),
      { shortcut, name, template }
    ]
    newBangShortcut = ''
    newBangName = ''
    newBangTemplate = ''
    save()
  }

  const handleRemoveCustomBang = (shortcut: string) => {
    if (!settings) return
    settings.custom_search_bangs = (settings.custom_search_bangs ?? []).filter(
      (b) => b.shortcut !== shortcut
    )
    save()
  }

  const save = () => {
    if (settings) window.api.updateUserConfigSettings(settings)
  }

  const updateSettingsPatch = (patch: Partial<UserSettings>) => {
    if (!settings) return
    settings = { ...settings, ...patch }
    save()
  }

  const applyColorScheme = (scheme: string) => {
    document.documentElement.dataset.colorScheme = scheme
    document.documentElement.style.colorScheme = scheme
  }

  const setDarkMode = (dark: boolean) => {
    if (!settings) return
    isDarkMode = dark
    settings.app_style = dark ? 'dark' : 'light'
    applyColorScheme(settings.app_style)
    save()
  }

  const setTabsOrientation = (raw: string) => {
    if (!settings) return
    settings.tabs_orientation = raw === 'horizontal' ? 'horizontal' : 'vertical'
    save()
  }

  const setBookmarksBarMode = (raw: string) => {
    if (!settings) return
    const nextMode = raw === 'always' || raw === 'off' ? raw : 'horizontal'
    settings.desk_customization = {
      ...(settings.desk_customization ?? {}),
      bookmarks_bar_mode: nextMode
    }
    save()
  }

  const TAB_SLEEP_OPTIONS = [
    { value: 0, label: 'Kapalı' },
    { value: 15, label: '15 dakika' },
    { value: 30, label: '30 dakika' },
    { value: 60, label: '60 dakika' }
  ] as const

  const setMemorySaver = (on: boolean) => {
    if (!settings) return
    settings.memory_saver = on
    save()
  }

  const setTabSleepMinutes = (raw: string) => {
    if (!settings) return
    const parsed = Number(raw)
    settings.tab_sleep_minutes = [0, 15, 30, 60].includes(parsed) ? parsed : 30
    save()
  }

  const normalizeSleepHostInput = (raw: string): string | null => {
    const trimmed = raw.trim().toLowerCase()
    if (!trimmed) return null
    try {
      const parsed = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
      const host = parsed.hostname.toLowerCase().replace(/^www\./, '')
      return host.includes('.') || host === 'localhost' ? host : null
    } catch {
      return null
    }
  }

  const handleAddSleepAllowHost = () => {
    if (!settings) return
    sleepAllowError = ''
    const host = normalizeSleepHostInput(newSleepAllowHost)
    if (!host) {
      sleepAllowError = 'Geçerli bir alan adı gir (ör. meet.google.com).'
      return
    }
    const existing = Array.isArray(settings.tab_sleep_allowlist) ? settings.tab_sleep_allowlist : []
    if (!existing.includes(host)) {
      settings.tab_sleep_allowlist = [...existing, host]
      save()
    }
    newSleepAllowHost = ''
  }

  const handleRemoveSleepAllowHost = (host: string) => {
    if (!settings) return
    const existing = Array.isArray(settings.tab_sleep_allowlist) ? settings.tab_sleep_allowlist : []
    settings.tab_sleep_allowlist = existing.filter((h) => h !== host)
    save()
  }

  const setSearchSuggestions = (on: boolean) => {
    if (!settings) return
    settings.search_suggestions = on
    save()
  }

  const setSearchEngine = (key: string) => {
    if (!settings) return
    settings.search_engine = key
    save()
  }

  /*
   * The bundled list is ~3 MB with ~1400 entries, repeated per bundle (main, preload,
   * renderer). Rendering it as one <pre> froze the window; parse it once, drop duplicates
   * and show only the names until a single entry is opened.
   */
  const parseLicenses = (raw: string): License[] => {
    const seen = new Map<string, License>()
    for (const block of raw.split(/\n-{3,}\n/)) {
      const name = block.match(/^Name:\s*(.+)$/m)?.[1]?.trim()
      if (!name) continue
      const version = block.match(/^Version:\s*(.+)$/m)?.[1]?.trim() ?? ''
      const key = `${name}@${version}`
      if (seen.has(key)) continue
      const license = block.match(/^License:\s*(.+)$/m)?.[1]?.trim() ?? ''
      const text = block
        .split(/\n={3,}\n/)
        .slice(1)
        .join('\n')
        .trim()
      seen.set(key, { name, version, license, text })
    }
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name))
  }

  const loadLicenses = async () => {
    if (licenseState === 'loading' || licenseState === 'ready') return
    licenseState = 'loading'
    try {
      const base = window.api.SettingsWindowEntrypoint.replace(/\/Settings\/settings\.html.*$/, '')
      const res = await fetch(`${base}/assets/dependencies.txt`)
      if (!res.ok) throw new Error(String(res.status))
      licenses = parseLicenses(await res.text())
      licenseState = licenses.length ? 'ready' : 'failed'
    } catch (err) {
      console.error('Could not load licenses', err)
      licenseState = 'failed'
    }
  }

  const toggleLicenses = () => {
    showLicenses = !showLicenses
    if (showLicenses) loadLicenses()
  }

  $: filteredLicenses = (licenses ?? []).filter((l) => {
    const q = licenseQuery.trim().toLowerCase()
    return !q || l.name.toLowerCase().includes(q) || l.license.toLowerCase().includes(q)
  })

  const openExternal = (url: string) => window.open(url, '_blank')

  onMount(prepareContextMenu)
  onMount(async () => {
    const config = await window.api.getUserConfig()
    settings = config.settings
    isDarkMode = settings.app_style === 'dark'
    applyColorScheme(settings.app_style || 'light')

    window.api.onUserConfigSettingsChange((next: UserSettings) => {
      settings = next
      isDarkMode = next.app_style === 'dark'
    })

    const info = await window.api.getAppInfo()
    version = info?.version ?? ''
    void refreshPermissions()
    void refreshGeminiKeyStatus()
    void checkUpdates(false)
  })
</script>

<main class:mac={isMac()}>
  <nav class="rail">
    <div class="rail-brand">
      <img src={appIcon} alt="" />
      <div>
        <strong>Nitorel Surf</strong>
        <span>Ayarlar</span>
      </div>
    </div>

    <div class="rail-tabs" role="tablist" aria-orientation="vertical">
      {#each tabs as tab (tab.id)}
        <button
          role="tab"
          class="tab"
          aria-selected={$activeTab === tab.id}
          class:active={$activeTab === tab.id}
          on:click={() => activeTab.set(tab.id)}
        >
          <Icon name={tab.icon} size="18" />
          <span>{tab.label}</span>
          {#if tab.id === 'general' && updateStatus?.available}
            <span
              class="rail-update-dot"
              title={`Yeni sürüm hazır: ${updateStatus.latest}`}
              aria-label={`Yeni sürüm hazır: ${updateStatus.latest}`}
            ></span>
          {/if}
        </button>
      {/each}
    </div>

    {#if version || updateStatus?.available}
      <div class="rail-foot">
        {#if version}<span>Sürüm {version}</span>{/if}
        {#if updateStatus?.available}
          <button
            type="button"
            class="rail-update-pill"
            data-settings-update-indicator
            title={`Yeni sürüm hazır: ${updateStatus.latest}`}
            on:click={() => activeTab.set('general')}
          >
            <span class="rail-update-dot" aria-hidden="true"></span>
            <span>Yeni: {updateStatus.latest}</span>
          </button>
        {/if}
      </div>
    {/if}
  </nav>

  <div class="content">
    {#if $activeTab === 'nitorel'}
      <article class="page">
        <header class="page-head">
          <h2>Nitorel</h2>
          <p>Hesap, Marks'a ekle ve Markdown kaydı.</p>
        </header>
        <NitorelSettings />
      </article>
    {:else if $activeTab === 'extensions'}
      <article class="page">
        <header class="page-head">
          <h2>Chrome Eklentileri</h2>
          <p>Chrome Web Mağazası’ndan CRX3 doğrulamalı eklenti kurulumu ve yönetimi.</p>
        </header>
        <ChromeExtensionsSettings />
      </article>
    {:else if $activeTab === 'passwords'}
      <article class="page">
        <header class="page-head">
          <h2>Şifreler ve Geçiş</h2>
          <p>Başka tarayıcıdan aktarım, şifreli yerel şifre kasası ve yerel iletişim profili.</p>
        </header>
        <PasswordsAndMigrationSettings {settings} onUpdateSettings={updateSettingsPatch} />
      </article>
    {:else if $activeTab === 'privacy'}
      <article class="page">
        <header class="page-head">
          <h2>Gizlilik</h2>
          <p>Tarama verileri, site izinleri ve site bazlı reklam engelleyici istisnaları.</p>
        </header>

        {#if settings}
          <section class="card">
            <h3>Bağlantı güvenliği</h3>
            <label class="row">
              <span class="row-text">
                <strong>Yalnızca HTTPS modu (HTTPS-Only)</strong>
                <small>
                  Şifrelenmemiş HTTP adreslerini otomatik olarak HTTPS’e yükseltir; yerel ağ
                  (localhost) adresleri etkilenmez.
                </small>
              </span>
              <input
                type="checkbox"
                class="switch"
                checked={!!settings.https_only_mode}
                on:change={(e) => setHttpsOnly(e.currentTarget.checked)}
              />
            </label>
            <label class="row">
              <span class="row-text">
                <strong>Önce HTTPS dene</strong>
                <small>
                  HTTP adreslerini önce HTTPS ile açar; site HTTPS desteklemiyorsa HTTP’ye geri
                  döner. Yerel ağ adresleri etkilenmez.
                </small>
              </span>
              <input
                type="checkbox"
                class="switch"
                checked={settings.https_upgrade !== false}
                on:change={(e) => setProtection('https_upgrade', e.currentTarget.checked)}
              />
            </label>
            <label class="row">
              <span class="row-text">
                <strong>Kimlik avı ve zararlı indirme uyarısı</strong>
                <small>
                  Bilinen sahte giriş sayfalarını ve zararlı yazılım dağıtan adresleri açmadan önce
                  uyarır. Listeler (malware-filter: phishing-filter, urlhaus-filter) günde bir
                  indirilir; ziyaret ettiğin adresler hiçbir yere gönderilmez.
                </small>
              </span>
              <input
                type="checkbox"
                class="switch"
                checked={settings.phishing_protection !== false}
                on:change={(e) => setProtection('phishing_protection', e.currentTarget.checked)}
              />
            </label>
            <label class="row">
              <span class="row-text">
                <strong>Bağlantılardaki takip parametrelerini temizle</strong>
                <small>
                  utm_source, fbclid, gclid gibi tıklama ve kampanya izleyicilerini sayfa açılmadan
                  adresten siler. Kaydettiğin bağlantılar da temiz kalır.
                </small>
              </span>
              <input
                type="checkbox"
                class="switch"
                checked={settings.strip_tracking_params !== false}
                on:change={(e) => setProtection('strip_tracking_params', e.currentTarget.checked)}
              />
            </label>
            {#if isLinuxDesktop}
              <label class="row">
                <span class="row-text">
                  <strong>Sistem proxy’sini kullan</strong>
                  <small>
                    Varsayılan olarak Surf doğrudan bağlanır, çünkü bozuk bir sistem proxy’si her
                    sayfayı açılmaz yapar. Şirket ağı gibi proxy gereken yerlerde aç. Yeniden
                    başlatınca geçerli olur.
                  </small>
                </span>
                <input
                  type="checkbox"
                  class="switch"
                  checked={!!settings.use_system_proxy}
                  on:change={(e) => setUseSystemProxy(e.currentTarget.checked)}
                />
              </label>
            {/if}
          </section>
        {/if}

        <section class="card">
          <h3>Tarama verilerini temizle</h3>

          <label class="row">
            <span class="row-text">
              <strong>Önbellek</strong>
              <small
                >Önbelleğe alınmış görsel ve sayfa dosyalarını siler. Oturumların korunur.</small
              >
            </span>
            <input type="checkbox" class="switch" bind:checked={clearCacheOpt} />
          </label>

          <label class="row">
            <span class="row-text">
              <strong>Çerezler ve oturumlar</strong>
              <small>Çoğu web sitesindeki oturumundan çıkış yapılır.</small>
            </span>
            <input type="checkbox" class="switch" bind:checked={clearCookiesOpt} />
          </label>

          <label class="row">
            <span class="row-text">
              <strong>Site depolama (LocalStorage, IndexedDB, Service Worker)</strong>
              <small>Web uygulamalarının tarayıcıda tuttuğu yerel verileri temizler.</small>
            </span>
            <input type="checkbox" class="switch" bind:checked={clearStorageOpt} />
          </label>

          <label class="row">
            <span class="row-text">
              <strong>Kayıtlı site izinleri</strong>
              <small>Hatırlanan kamera, mikrofon, bildirim ve konum kararlarını sıfırlar.</small>
            </span>
            <input type="checkbox" class="switch" bind:checked={clearPermsOpt} />
          </label>

          <div class="privacy-actions">
            <button class="btn primary" disabled={clearingData} on:click={handleClearBrowsingData}>
              {clearingData ? 'Temizleniyor…' : 'Seçilenleri Temizle'}
            </button>
            {#if clearStatus}
              <span class="status-note">{clearStatus}</span>
            {/if}
          </div>
        </section>

        <section class="card">
          <div class="card-head-row">
            <h3>Site izinleri</h3>
            {#if storedPermissions.length > 0}
              <button class="btn" on:click={handleClearAllPermissions}>Tümünü sıfırla</button>
            {/if}
          </div>

          {#if !permissionsLoaded}
            <p class="muted">İzinler yükleniyor…</p>
          {:else if storedPermissions.length === 0}
            <p class="muted">
              Henüz hatırlanan site izni yok. Kamera, mikrofon, konum veya bildirim sorulduğunda "Bu
              kararı hatırla" dersen burada listelenir.
            </p>
          {:else}
            <ul class="privacy-list">
              {#each storedPermissions as item (`${item.sessionId}:${item.origin}:${item.permission}`)}
                <li>
                  <div class="perm-info">
                    <strong>{item.origin}</strong>
                    <small>{formatPermissionLabel(item.permission)}</small>
                  </div>
                  <div class="perm-right">
                    <span class="perm-pill" class:allowed={item.allowed}>
                      {item.allowed ? 'İzinli' : 'Engelli'}
                    </span>
                    <button class="btn small" on:click={() => handleRevokePermission(item)}>
                      Kaldır
                    </button>
                  </div>
                </li>
              {/each}
            </ul>
          {/if}
        </section>

        {#if settings}
          <section class="card">
            <h3>Reklam engelleyici site istisnaları</h3>
            <p class="muted">
              Reklam engelleyicinin bozduğu siteleri buradan veya adres çubuğundaki kalkan
              düğmesinden istisna listesine ekleyebilirsin.
            </p>

            <form class="allowlist-form" on:submit|preventDefault={handleAddAllowlistDomain}>
              <input
                type="text"
                class="search"
                placeholder="ornek.com"
                bind:value={newAllowlistDomain}
              />
              <button type="submit" class="btn">Ekle</button>
            </form>
            {#if allowlistError}
              <p class="error-note">{allowlistError}</p>
            {/if}

            {#if (settings.adblock_allowlist ?? []).length === 0}
              <p class="muted">Henüz özel istisna eklenmedi.</p>
            {:else}
              <ul class="privacy-list">
                {#each settings.adblock_allowlist ?? [] as host (host)}
                  <li>
                    <strong>{host}</strong>
                    <button class="btn small" on:click={() => handleRemoveAllowlistDomain(host)}>
                      Kaldır
                    </button>
                  </li>
                {/each}
              </ul>
            {/if}
          </section>
        {/if}
      </article>
    {:else}
      <article class="page">
        <header class="page-head">
          <h2>Genel</h2>
          <p>Görünüm, performans ve arama.</p>
        </header>

        {#if settings}
          <section class="card">
            <h3>Görünüm ve performans</h3>

            <label class="row">
              <span class="row-text">
                <strong>Koyu tema</strong>
                <small>Uygulamayı koyu görünümde kullan.</small>
              </span>
              <input
                type="checkbox"
                class="switch"
                checked={isDarkMode}
                on:change={(e) => setDarkMode(e.currentTarget.checked)}
              />
            </label>

            <label class="row">
              <span class="row-text">
                <strong>Sekme düzeni</strong>
                <small
                  >Dikey (sol kenar çubuğu) veya yatay (üst çubuk) sekme görünümü · Ctrl+Shift+O.</small
                >
              </span>
              <select
                data-settings-tabs-orientation
                value={settings.tabs_orientation === 'horizontal' ? 'horizontal' : 'vertical'}
                on:change={(e) => setTabsOrientation(e.currentTarget.value)}
              >
                <option value="vertical">Dikey (solda)</option>
                <option value="horizontal">Yatay (üstte)</option>
              </select>
            </label>

            <label class="row">
              <span class="row-text">
                <strong>Yer imi çubuğu</strong>
                <small>Klasörlere ve sabit bağlantılara hızlı erişim çubuğu.</small>
              </span>
              <select
                data-settings-bookmarks-bar-mode
                value={settings.desk_customization?.bookmarks_bar_mode ?? 'horizontal'}
                on:change={(e) => setBookmarksBarMode(e.currentTarget.value)}
              >
                <option value="horizontal">Yatay sekmelerde</option>
                <option value="always">Her zaman göster</option>
                <option value="off">Gizle</option>
              </select>
            </label>

            <label class="row">
              <span class="row-text">
                <strong>Bellek tasarrufu</strong>
                <small>
                  Sıcak sekme ve menü havuzlarını yalnız gerektiğinde hazırlar, etkin olmayan sekme
                  önizlemelerini bırakır ve boşta kalan sekmeleri güvenle uyutur.
                </small>
              </span>
              <input
                type="checkbox"
                class="switch"
                checked={!!settings.memory_saver}
                on:change={(e) => setMemorySaver(e.currentTarget.checked)}
              />
            </label>

            <label class="row" class:disabled={!settings.memory_saver}>
              <span class="row-text">
                <strong>Sekme uyutma süresi</strong>
                <small>
                  Bellek tasarrufu açıkken dokunulmayan arka plan sekmelerini uyutup belleği
                  boşaltır; tıklayınca geçmişiyle uyanır. Sabit, sesli, form yazılan, indirme veya
                  AI aktif sekmeler korunur.
                </small>
              </span>
              <select
                value={String(settings.tab_sleep_minutes ?? 30)}
                disabled={!settings.memory_saver}
                on:change={(e) => setTabSleepMinutes(e.currentTarget.value)}
              >
                {#each TAB_SLEEP_OPTIONS as opt (opt.value)}
                  <option value={String(opt.value)}>{opt.label}</option>
                {/each}
              </select>
            </label>

            <div class="sleep-allowlist" data-settings-sleep-allowlist>
              <span class="row-text">
                <strong>Hiç uyutulmayacak siteler</strong>
                <small>
                  E-posta, toplantı veya mesajlaşma sitelerini burada tutabilir ya da sekme sağ tık
                  menüsünden ekleyebilirsin.
                </small>
              </span>
              <form class="allowlist-form" on:submit|preventDefault={handleAddSleepAllowHost}>
                <input
                  type="text"
                  class="search"
                  placeholder="mail.google.com"
                  bind:value={newSleepAllowHost}
                />
                <button type="submit" class="btn">Ekle</button>
              </form>
              {#if sleepAllowError}
                <p class="error-note">{sleepAllowError}</p>
              {/if}
              {#if (settings.tab_sleep_allowlist ?? []).length > 0}
                <ul class="privacy-list">
                  {#each settings.tab_sleep_allowlist ?? [] as host (host)}
                    <li>
                      <strong>{host}</strong>
                      <button
                        type="button"
                        class="btn small"
                        on:click={() => handleRemoveSleepAllowHost(host)}
                      >
                        Kaldır
                      </button>
                    </li>
                  {/each}
                </ul>
              {/if}
            </div>
            <label class="row">
              <span class="row-text">
                <strong>Yazım denetimi</strong>
                <small>
                  Web formlarında Türkçe ve İngilizce yazım denetimini etkinleştirir (sağ tıkla
                  düzeltme önerileri).
                </small>
              </span>
              <input
                type="checkbox"
                class="switch"
                checked={settings.spellcheck_enabled !== false}
                on:change={(e) => setSpellcheck(e.currentTarget.checked)}
              />
            </label>

            <label class="row">
              <span class="row-text">
                <strong>İndirilenleri İndirilenler klasörüne de kaydet</strong>
                <small>
                  Açıkken dosya indirirken kayıt konumu sorulur ve seçtiğin klasöre de kaydedilir.
                </small>
              </span>
              <input
                type="checkbox"
                class="switch"
                checked={!!settings.save_to_user_downloads}
                on:change={(e) => setSaveToDownloads(e.currentTarget.checked)}
              />
            </label>

            <label class="row">
              <span class="row-text">
                <strong>Otomatik Picture-in-Picture (PiP)</strong>
                <small>
                  Video oynatan sekmeden ayrıldığında videoyu küçük yüzen pencerede sürdürmeyi
                  dener.
                </small>
              </span>
              <input
                type="checkbox"
                class="switch"
                checked={!!settings.auto_toggle_pip}
                on:change={(e) => setAutoTogglePip(e.currentTarget.checked)}
              />
            </label>

            <label class="row">
              <span class="row-text">
                <strong>Sayfa içi bağlantıları açılır pencerede (Glance) aç</strong>
                <small>
                  Makale içi dış bağlantıları ve yeni sekme bağlantılarını açılır önizleme
                  penceresinde açar; tek tıkla yeni sekmeye taşıyabilirsin.
                </small>
              </span>
              <input
                type="checkbox"
                class="switch"
                checked={settings.open_links_in_glance !== false}
                on:change={(e) => setOpenLinksInGlance(e.currentTarget.checked)}
              />
            </label>
          </section>

          <section class="card">
            <h3>Arama</h3>
            <label class="row">
              <span class="row-text">
                <strong>Varsayılan arama motoru</strong>
                <small>Adres çubuğuna yazılan aramalar bu motorla açılır.</small>
              </span>
              <select
                value={settings.search_engine}
                on:change={(e) => setSearchEngine(e.currentTarget.value)}
              >
                {#each searchEngines as engine (engine.key)}
                  <option value={engine.key}>{engineLabel(engine.key)}</option>
                {/each}
              </select>
            </label>

            <label class="row">
              <span class="row-text">
                <strong>Yazarken arama önerileri</strong>
                <small>
                  Açıksa adres çubuğuna yazdıkların, öneri almak için yazarken arama motoruna
                  gönderilir. Şimdilik yalnız Google öneri sunar; başka motorda hiçbir şey
                  gönderilmez.
                </small>
              </span>
              <input
                type="checkbox"
                class="switch"
                checked={!!settings.search_suggestions}
                on:change={(e) => setSearchSuggestions(e.currentTarget.checked)}
              />
            </label>

            <div class="bangs-box">
              <strong>Arama kısayolları (Bang’ler)</strong>
              <small class="muted">
                Adres çubuğuna <code>@gh electron</code>, <code>@yt lo-fi</code>,
                <code>@mdn fetch</code>, <code>@w osmanlı</code>, <code>@arch hyprland</code> gibi yazarak
                doğrudan o sitede arayabilirsin.
              </small>
              <div class="bang-chips">
                {#each BUILT_IN_SEARCH_BANGS.slice(0, 9) as b (b.shortcut)}
                  <span class="bang-chip">@{b.shortcut} · {b.name}</span>
                {/each}
              </div>

              <form class="bang-form" on:submit|preventDefault={handleAddCustomBang}>
                <input
                  type="text"
                  class="search short"
                  placeholder="@kisa"
                  bind:value={newBangShortcut}
                />
                <input type="text" class="search short" placeholder="Ad" bind:value={newBangName} />
                <input
                  type="text"
                  class="search"
                  placeholder="https://site.com/search?q=%s"
                  bind:value={newBangTemplate}
                />
                <button type="submit" class="btn">Ekle</button>
              </form>
              {#if bangError}
                <p class="error-note">{bangError}</p>
              {/if}

              {#if (settings.custom_search_bangs ?? []).length > 0}
                <ul class="privacy-list">
                  {#each settings.custom_search_bangs ?? [] as b (b.shortcut)}
                    <li>
                      <div class="perm-info">
                        <strong>@{b.shortcut} · {b.name}</strong>
                        <small>{b.template}</small>
                      </div>
                      <button
                        type="button"
                        class="btn small"
                        on:click={() => handleRemoveCustomBang(b.shortcut)}
                      >
                        Kaldır
                      </button>
                    </li>
                  {/each}
                </ul>
              {/if}
            </div>
          </section>
          <section class="card">
            <h3>Sayfa Özeti (Gemini AI)</h3>
            <p class="muted">
              Herhangi bir web sayfasında sağ tıklayıp <strong>Sayfayı Özetle (AI)</strong> veya
              seçili metinde <strong>Seçimi Özetle (AI)</strong> diyerek uzun makale ve landing sayfalarını
              saniyeler içinde özetleyebilirsin. Google AI Studio üzerinden ücretsiz Gemini anahtarı
              alabilirsin; anahtar cihazında şifreli saklanır ve buluta gönderilmez.
            </p>
            <div class="row">
              <span class="row-text">
                <strong>Durum</strong>
                <small>
                  {#if geminiConfigured}
                    Gemini API anahtarı kayıtlı ({geminiModel})
                  {:else}
                    Anahtar eklenmedi — sağ tık özeti şimdilik yerel hızlı özetle çalışır
                  {/if}
                </small>
              </span>
              <button
                type="button"
                class="btn small"
                on:click={() => openExternal('https://aistudio.google.com/apikey')}
              >
                Ücretsiz Gemini anahtarı al ↗
              </button>
            </div>
            <form class="allowlist-form" on:submit|preventDefault={handleSaveGeminiKey}>
              <input
                type="password"
                class="search"
                autocomplete="off"
                spellcheck="false"
                placeholder={geminiConfigured
                  ? 'Yeni Gemini API anahtarıyla değiştir…'
                  : 'AIza… (Google AI Studio API anahtarı)'}
                bind:value={geminiKeyInput}
              />
              <button type="submit" class="btn primary" disabled={geminiBusy}>
                {geminiBusy ? 'Kaydediliyor…' : 'Kaydet'}
              </button>
              {#if geminiConfigured}
                <button
                  type="button"
                  class="btn"
                  disabled={geminiBusy}
                  on:click={handleClearGeminiKey}
                >
                  Kaldır
                </button>
              {/if}
            </form>
            {#if geminiErrorMsg}
              <p class="error-note">{geminiErrorMsg}</p>
            {:else if geminiStatusMsg}
              <p class="status-note">{geminiStatusMsg}</p>
            {/if}
          </section>
        {/if}

        <section class="card">
          <h3>Hakkında</h3>
          <div class="about">
            <img src={appIcon} alt="" />
            <div>
              <strong>Nitorel Surf</strong>
              {#if version}<span class="version-pill">{version}</span>{/if}
              <small>Okuyan, vurgulayan ve Nitorel'e gönderen PKM tarayıcısı.</small>
            </div>
          </div>

          {#if updateStatus?.available}
            <div class="update-banner" data-settings-update-banner>
              <div class="update-banner-head">
                <span class="rail-update-dot" aria-hidden="true"></span>
                <strong>Yeni sürüm hazır: {updateStatus.latest}</strong>
              </div>
              <p class="update-banner-hint">
                {#if updateStatus.channel === 'windows-installer'}
                  Yeni Windows kurucusunu (.exe) GitHub Releases üzerinden indirip kurabilirsiniz.
                {:else if updateStatus.channel === 'pacman'}
                  Arch / Omarchy üzerinde güncellemek için terminalde <code>pacman -Syu</code>
                  çalıştırabilirsiniz.
                {:else}
                  Güncelleme yönergeleri için indirme sayfasını açabilirsiniz.
                {/if}
              </p>
              {#if updateStatus.notes}
                <p class="update-banner-notes">{updateStatus.notes}</p>
              {/if}
              <div class="update-banner-actions">
                {#if updateStatus.channel === 'windows-installer' && updateStatus.sha256}
                  <button
                    type="button"
                    class="btn primary small"
                    disabled={downloadingWinUpdate}
                    on:click={() => void handleDownloadWindowsUpdate()}
                  >
                    {downloadingWinUpdate
                      ? 'Doğrulanıyor ve indiriliyor…'
                      : 'Windows kurucusunu indir ve doğrula (.exe)'}
                  </button>
                {/if}
                <button
                  type="button"
                  class="btn {updateStatus.channel === 'windows-installer' && updateStatus.sha256
                    ? 'small'
                    : 'primary small'}"
                  on:click={() =>
                    openExternal(updateStatus?.url || 'https://nitorel.surf/#kurulum')}
                >
                  {updateStatus.channel === 'windows-installer'
                    ? 'Sürüm sayfasını aç'
                    : 'Güncelleme yönergelerini aç'}
                </button>
              </div>
              {#if winUpdateStatus}
                <p class="status-note">{winUpdateStatus}</p>
              {/if}
              {#if winUpdateError}
                <p class="error-note">{winUpdateError}</p>
              {/if}
            </div>
          {:else if updateChecked && updateStatus}
            <p class="update-uptodate" data-settings-update-uptodate>
              Güncel — en son sürümü kullanıyorsunuz ({updateStatus.current || version}).
            </p>
          {/if}

          <div class="links">
            <button
              type="button"
              class="btn"
              disabled={checkingUpdate}
              on:click={() => void checkUpdates(true)}
            >
              {checkingUpdate ? 'Kontrol ediliyor…' : 'Güncellemeleri kontrol et'}
            </button>
            <button class="btn" on:click={() => openExternal(SITE_URL)}>Web sitesi</button>
            <button class="btn" on:click={() => openExternal(REPO_URL)}>Kaynak kodu</button>
          </div>

          <p class="support-note" data-settings-support>
            Surf ücretsiz ve reklamsız. İşine yarıyorsa
            <button type="button" class="link-btn" on:click={() => openExternal(SUPPORT_URL)}
              >projeyi destekleyebilirsin</button
            >.
          </p>

          <div class="disclosure">
            <button
              class="disclosure-trigger"
              aria-expanded={showLicenses}
              on:click={toggleLicenses}
            >
              <span class="chevron" class:open={showLicenses}>
                <Icon name="chevron.right" size="14" />
              </span>
              Açık kaynak lisansları
              {#if licenses}<span class="count">{licenses.length}</span>{/if}
            </button>

            {#if showLicenses}
              <div class="licenses">
                {#if licenseState === 'loading'}
                  <p class="muted">Lisanslar yükleniyor…</p>
                {:else if licenseState === 'failed'}
                  <p class="muted">
                    Lisans listesi bu derlemede bulunamadı. Kaynak koddaki lisans dosyalarına
                    bakabilirsin.
                  </p>
                {:else if licenses}
                  <input
                    class="search"
                    type="search"
                    placeholder="Paket ya da lisans ara"
                    bind:value={licenseQuery}
                  />
                  <ul>
                    {#each filteredLicenses as l (l.name + '@' + l.version)}
                      <li>
                        <details>
                          <summary>
                            <span class="pkg">{l.name}</span>
                            <span class="ver">{l.version}</span>
                            <span class="lic">{l.license || '—'}</span>
                          </summary>
                          {#if l.text}<pre>{l.text}</pre>{/if}
                        </details>
                      </li>
                    {:else}
                      <li class="muted">Eşleşen paket yok.</li>
                    {/each}
                  </ul>
                {/if}
              </div>
            {/if}
          </div>
        </section>
      </article>
    {/if}
  </div>
</main>

<style lang="scss">
  :global(*) {
    box-sizing: border-box;
  }

  :global(html),
  :global(body),
  :global(#app) {
    width: 100%;
    height: 100%;
    margin: 0;
    overflow: hidden;
  }

  main {
    --sub: color-mix(in srgb, currentColor 64%, transparent);
    --line: color-mix(in srgb, currentColor 16%, transparent);
    --accent: #c9853e;

    position: fixed;
    inset: 0;
    display: flex;
    color: var(--nt-ink, #1b1712);
    background: var(--nt-paper, #fbf6ec);
    font-family: var(--default, Inter, system-ui, sans-serif);
    font-size: 15px;
  }

  /* ---------- rail ---------- */
  .rail {
    flex: none;
    width: 220px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 20px 12px 16px;
    background-color: var(--nt-paper-2, #efe4cf);
    background-image: radial-gradient(var(--nt-dot, #d9cfbd) 1px, transparent 1.2px);
    background-size: 14px 14px;
    border-right: 1.5px solid var(--nt-line, #1b1712);
    -webkit-app-region: drag;
    user-select: none;
  }

  /* Room for the macOS traffic lights. */
  main.mac .rail {
    padding-top: 56px;
  }

  .rail-brand {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 6px 14px;
    border-bottom: 1px dashed var(--line);

    img {
      width: 34px;
      height: 34px;
    }
    div {
      display: grid;
      line-height: 1.25;
    }
    strong {
      font-size: 0.95rem;
      font-weight: 700;
    }
    span {
      font-size: 0.78rem;
      color: var(--sub);
    }
  }

  .rail-tabs {
    display: grid;
    gap: 4px;
  }

  .tab {
    -webkit-app-region: no-drag;
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 8px 12px;
    border-radius: 10px;
    border: 1.5px solid transparent;
    background: transparent;
    color: var(--sub);
    font: inherit;
    font-size: 13.5px;
    font-weight: 600;
    text-align: left;
    cursor: pointer;

    &:hover {
      color: var(--nt-ink, #1b1712);
      background: color-mix(in srgb, var(--nt-card, #fff) 70%, transparent);
    }

    &:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 1px;
    }

    &.active {
      color: var(--nt-ink, #1b1712);
      background: var(--nt-card, #fff);
      border-color: var(--nt-line, #1b1712);
      box-shadow: 0 2px 0 var(--nt-shadow, #1b1712);
    }
  }

  .rail-foot {
    margin-top: auto;
    padding: 0 8px;
    display: grid;
    gap: 8px;
    font-size: 0.75rem;
    color: var(--sub);
  }

  .rail-update-dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    flex-shrink: 0;
    margin-left: auto;
    background: #d95d1e;
    box-shadow: 0 0 0 2px rgba(217, 93, 30, 0.22);
  }

  .rail-update-pill {
    -webkit-app-region: no-drag;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    width: fit-content;
    padding: 4px 10px;
    border-radius: 999px;
    border: 1px solid color-mix(in srgb, var(--accent) 52%, transparent);
    background: color-mix(in srgb, var(--nt-peach, #f2c48d) 34%, transparent);
    color: var(--nt-ink, #1b1712);
    font: inherit;
    font-size: 0.74rem;
    font-weight: 650;
    cursor: pointer;

    .rail-update-dot {
      margin-left: 0;
    }

    &:hover {
      background: color-mix(in srgb, var(--nt-peach, #f2c48d) 54%, transparent);
    }
  }

  .update-banner {
    display: grid;
    gap: 8px;
    padding: 12px 14px;
    border-radius: 12px;
    border: 1px solid rgba(162, 86, 20, 0.34);
    background: color-mix(in srgb, var(--nt-peach, #f2c48d) 24%, transparent);
  }

  .update-banner-head {
    display: flex;
    align-items: center;
    gap: 8px;

    .rail-update-dot {
      margin-left: 0;
    }

    strong {
      font-size: 0.92rem;
    }
  }

  .update-banner-hint,
  .update-banner-notes {
    margin: 0;
    font-size: 0.82rem;
    line-height: 1.45;
    color: var(--sub);
  }

  .update-banner-hint code {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.78rem;
    padding: 1px 5px;
    border-radius: 5px;
    background: color-mix(in srgb, currentColor 10%, transparent);
  }

  .update-banner-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding-top: 2px;
  }

  .update-uptodate {
    margin: 0;
    font-size: 0.82rem;
    color: var(--sub);
  }

  /* ---------- content ---------- */
  .content {
    flex: 1;
    min-width: 0;
    overflow-y: auto;
    padding: 40px 32px 56px;
  }

  .page {
    display: grid;
    gap: 14px;
    width: 100%;
    max-width: 620px;
    margin: 0 auto;
  }

  .page-head {
    margin-bottom: 4px;

    h2 {
      margin: 0;
      font-family: var(--font-serif, 'Gambarino', Georgia, serif);
      font-size: 2rem;
      font-weight: 400;
    }
    p {
      margin: 4px 0 0;
      color: var(--sub);
      font-size: 0.92rem;
    }
  }

  .card {
    display: grid;
    gap: 14px;
    padding: 16px;
    border: 1px solid var(--line);
    border-radius: 14px;
    background: var(--nt-card, #fff);

    h3 {
      margin: 0;
      font-size: 1rem;
      font-weight: 650;
    }
  }

  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    cursor: pointer;

    & + .row {
      padding-top: 14px;
      border-top: 1px solid var(--line);
    }
  }

  .row-text {
    display: grid;
    gap: 3px;
    min-width: 0;

    strong {
      font-size: 0.92rem;
      font-weight: 600;
    }
    small {
      color: var(--sub);
      font-size: 0.8rem;
      line-height: 1.45;
    }
  }

  .row.disabled .row-text {
    opacity: 0.62;
  }

  .switch {
    appearance: none;
    flex: none;
    position: relative;
    width: 38px;
    height: 22px;
    margin: 0;
    border-radius: 999px;
    border: 1.5px solid var(--nt-line, #1b1712);
    background: color-mix(in srgb, currentColor 12%, transparent);
    cursor: pointer;
    transition: background-color 120ms ease-out;

    &::after {
      content: '';
      position: absolute;
      top: 2px;
      left: 2px;
      width: 15px;
      height: 15px;
      border-radius: 50%;
      background: var(--nt-card, #fff);
      border: 1.5px solid var(--nt-line, #1b1712);
      transition: transform 140ms ease-out;
    }

    &:checked {
      background: var(--nt-peach, #f2c48d);
    }
    &:checked::after {
      transform: translateX(16px);
    }
    &:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
  }

  select {
    flex: none;
    min-width: 160px;
    min-height: 38px;
    padding: 6px 10px;
    border-radius: 10px;
    border: 1px solid var(--line);
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 0.9rem;
    cursor: pointer;

    &:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }

    &:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 1px;
    }

    option {
      background: var(--nt-card, #fff);
      color: var(--nt-ink, #1b1712);
    }
  }

  .about {
    display: flex;
    align-items: center;
    gap: 14px;

    img {
      width: 52px;
      height: 52px;
      flex: none;
    }
    div {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 8px;
    }
    strong {
      font-size: 1.05rem;
      font-weight: 650;
    }
    small {
      flex-basis: 100%;
      color: var(--sub);
      font-size: 0.85rem;
    }
  }

  .support-note {
    margin: 10px 0 0;
    color: var(--sub);
    font-size: 0.85rem;
  }

  .link-btn {
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;
  }

  .version-pill {
    font-size: 0.75rem;
    font-weight: 600;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--nt-peach, #f2c48d);
    color: #1b1712;
    border: 1.5px solid var(--nt-line, #1b1712);
  }

  .links {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .btn {
    min-height: 36px;
    padding: 0 14px;
    border-radius: 10px;
    border: 1px solid var(--line);
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 0.85rem;
    font-weight: 600;
    cursor: pointer;

    &:hover {
      background: color-mix(in srgb, currentColor 6%, transparent);
    }
  }

  .disclosure {
    padding-top: 12px;
    border-top: 1px solid var(--line);
  }

  .disclosure-trigger {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 0;
    border: none;
    background: none;
    color: inherit;
    font: inherit;
    font-size: 0.9rem;
    font-weight: 600;
    cursor: pointer;

    &:hover {
      color: var(--accent);
    }

    .count {
      font-size: 0.75rem;
      font-weight: 500;
      color: var(--sub);
    }
  }

  .chevron {
    display: inline-flex;
    transition: transform 140ms ease-out;

    &.open {
      transform: rotate(90deg);
    }
  }

  .licenses {
    display: grid;
    gap: 8px;
    margin-top: 8px;

    ul {
      max-height: 320px;
      overflow-y: auto;
      margin: 0;
      padding: 0;
      list-style: none;
      border: 1px solid var(--line);
      border-radius: 10px;
    }

    li + li {
      border-top: 1px solid var(--line);
    }

    li.muted {
      padding: 10px 12px;
    }

    summary {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto auto;
      gap: 10px;
      padding: 7px 12px;
      font-size: 0.82rem;
      cursor: pointer;
      list-style: none;

      &::-webkit-details-marker {
        display: none;
      }
      &:hover {
        background: color-mix(in srgb, currentColor 5%, transparent);
      }
    }

    .pkg {
      font-weight: 600;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ver,
    .lic {
      color: var(--sub);
      white-space: nowrap;
    }

    pre {
      margin: 0;
      padding: 10px 12px 12px;
      max-height: 240px;
      overflow: auto;
      font-size: 0.75rem;
      line-height: 1.5;
      white-space: pre-wrap;
      user-select: text;
      background: color-mix(in srgb, currentColor 4%, transparent);
    }
  }

  .search {
    width: 100%;
    min-height: 36px;
    padding: 6px 12px;
    border-radius: 10px;
    border: 1px solid var(--line);
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 0.85rem;

    &:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 1px;
    }
  }

  .muted {
    margin: 0;
    color: var(--sub);
    font-size: 0.85rem;
  }

  .card-head-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .privacy-actions {
    display: flex;
    align-items: center;
    gap: 12px;
    padding-top: 6px;
  }

  .btn.primary {
    background: var(--nt-peach, #f2c48d);
    color: #1b1712;
    border-color: var(--nt-line, #1b1712);
  }

  .btn.small {
    min-height: 28px;
    padding: 0 10px;
    font-size: 0.78rem;
  }

  .status-note {
    font-size: 0.82rem;
    color: var(--sub);
  }

  .error-note {
    margin: 0;
    font-size: 0.8rem;
    color: #dc2626;
  }

  .allowlist-form {
    display: flex;
    gap: 8px;
  }

  .privacy-list {
    margin: 0;
    padding: 0;
    list-style: none;
    border: 1px solid var(--line);
    border-radius: 10px;
    overflow: hidden;

    li {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 9px 12px;
      font-size: 0.85rem;
    }

    li + li {
      border-top: 1px solid var(--line);
    }
  }

  .perm-info {
    display: grid;
    gap: 2px;
    min-width: 0;

    strong {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    small {
      color: var(--sub);
      font-size: 0.78rem;
    }
  }

  .perm-right {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .perm-pill {
    font-size: 0.73rem;
    font-weight: 650;
    padding: 2px 8px;
    border-radius: 999px;
    background: rgba(220, 38, 38, 0.14);
    color: #b91c1c;

    &.allowed {
      background: rgba(22, 163, 74, 0.14);
      color: #15803d;
    }
  }

  .bangs-box {
    display: grid;
    gap: 10px;
    padding-top: 14px;
    border-top: 1px solid var(--line);

    strong {
      font-size: 0.92rem;
    }

    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.8rem;
      padding: 1px 5px;
      border-radius: 5px;
      background: color-mix(in srgb, currentColor 8%, transparent);
    }
  }

  .bang-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .bang-chip {
    font-size: 0.74rem;
    font-weight: 600;
    padding: 3px 8px;
    border-radius: 999px;
    border: 1px solid var(--line);
    color: var(--sub);
  }

  .bang-form {
    display: grid;
    grid-template-columns: 90px 110px 1fr auto;
    gap: 8px;
  }

  .search.short {
    min-width: 0;
  }
</style>
