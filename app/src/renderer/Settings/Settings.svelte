<script lang="ts">
  import { onMount, onDestroy } from 'svelte'
  import { writable } from 'svelte/store'
  import { Icon } from '@deta/icons'
  import { isMac } from '@deta/utils'
  import {
    appLanguage,
    normalizeAppLanguage,
    pickLang,
    setAppLanguage,
    t,
    type AppLanguage
  } from '@deta/utils/i18n'
  import {
    BUILT_IN_SEARCH_BANGS,
    CUSTOM_BANG_PRESETS,
    CUSTOM_SEARCH_ENGINE_KEY,
    CUSTOM_SEARCH_PRESETS,
    SEARCH_ENGINES,
    sanitizeCustomSearchUrl
  } from '@deta/utils/browser'
  import {
    type AiProviderMode,
    type AppFontPreset,
    type AppThemeId,
    type SettingsWindowTab,
    type UserSettings
  } from '@deta/types'
  import {
    ACCENT_COLOR_SWATCHES,
    APP_FONT_PRESETS,
    APP_THEME_PRESETS,
    READER_FONT_SCALES,
    applyThemeAppearanceToDocument,
    normalizeAppFontPreset,
    normalizeAppTheme,
    normalizeReaderFontScale,
    sanitizeAccentColor
  } from '../../shared/themePresets'
  import {
    applyFullToolbarPreset,
    applyMinimalToolbarPreset,
    normalizeDeskCustomization,
    resetDeskCustomization,
    type NormalizedDeskCustomization
  } from '../../shared/deskCustomization'
  import { OPENAI_COMPATIBLE_PRESETS } from '../../main/openaiCompatiblePolicy'
  import { prepareContextMenu } from '@deta/ui'

  import appIcon from '../assets/icon.png'
  import NitorelSettings from './components/NitorelSettings.svelte'
  import PasswordsAndMigrationSettings from './components/PasswordsAndMigrationSettings.svelte'
  import ChromeExtensionsSettings from './components/ChromeExtensionsSettings.svelte'
  import { parseLicenses, type License } from './licenses'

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
  let currentLang: AppLanguage = appLanguage.get()
  let L: (tr: string, en: string) => string = (tr, en) => pickLang(tr, en, currentLang)
  onDestroy(
    appLanguage.subscribe((lang) => {
      currentLang = lang
      L = (tr, en) => pickLang(tr, en, lang)
    })
  )

  const setAppLanguageSetting = (raw: string) => {
    if (!settings) return
    const next = normalizeAppLanguage(raw)
    setAppLanguage(next)
    document.title = pickLang('Ayarlar — Nitorel Surf', 'Settings — Nitorel Surf', next)
    settings = {
      ...settings,
      app_language: next,
      language_selected: true
    }
    save()
  }

  type UpdateInfo = {
    available: boolean
    current: string
    latest: string
    url: string
    notes: string
    notesEn?: string
    channel?: 'pacman' | 'windows-installer' | 'macos-dmg' | 'manual'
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
    winUpdateStatus = L(
      'Windows kurucusu indiriliyor ve SHA-256 doğrulaması yapılıyor…',
      'Downloading Windows installer and verifying SHA-256…'
    )
    winUpdateError = ''
    try {
      const res = await window.api.downloadWindowsUpdate?.()
      if (res?.ok) {
        winUpdateStatus = L(
          `Doğrulandı (SHA-256) ve İndirilenler klasörüne kaydedildi: ${res.filePath}`,
          `Verified (SHA-256) and saved to Downloads: ${res.filePath}`
        )
      } else {
        winUpdateStatus = ''
        winUpdateError =
          res?.error || L('Windows kurucusu indirilemedi.', 'Failed to download Windows installer.')
      }
    } catch (err) {
      winUpdateStatus = ''
      winUpdateError =
        err instanceof Error
          ? err.message
          : L('Windows kurucusu indirilemedi.', 'Failed to download Windows installer.')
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

  const getTabs = (lang: AppLanguage) =>
    [
      { id: 'nitorel', label: 'Nitorel', icon: 'bookmark' },
      { id: 'general', label: pickLang('Genel', 'General', lang), icon: 'settings' },
      { id: 'extensions', label: pickLang('Eklentiler', 'Extensions', lang), icon: 'puzzle' },
      {
        id: 'passwords',
        label: pickLang('Şifreler ve Geçiş', 'Passwords & Migration', lang),
        icon: 'user'
      },
      { id: 'privacy', label: pickLang('Gizlilik', 'Privacy', lang), icon: 'adblockon' }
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

  const PERMISSION_LABELS: Record<string, [string, string]> = {
    'media:audio': ['Mikrofon', 'Microphone'],
    'media:video': ['Kamera', 'Camera'],
    'media:audio:video': ['Kamera ve Mikrofon', 'Camera and Microphone'],
    geolocation: ['Konum', 'Location'],
    'geolocation-approximate': ['Yaklaşık Konum', 'Approximate Location'],
    notifications: ['Bildirimler', 'Notifications'],
    'clipboard-read': ['Pano Okuma', 'Clipboard Read'],
    'window-management': ['Pencere Yönetimi', 'Window Management'],
    'persistent-storage': ['Kalıcı Depolama', 'Persistent Storage'],
    pointerLock: ['İmleç Kilidi', 'Pointer Lock'],
    keyboardLock: ['Klavye Kilidi', 'Keyboard Lock']
  }

  const formatPermissionLabel = (perm: string, lang: AppLanguage) => {
    if (perm.startsWith('openExternal:')) {
      const target = perm.slice('openExternal:'.length)
      return pickLang(`Harici Uygulama (${target})`, `External App (${target})`, lang)
    }
    const pair = PERMISSION_LABELS[perm]
    return pair ? pickLang(pair[0], pair[1], lang) : perm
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
      clearStatus = L(
        'Temizlemek için en az bir veri türü seç.',
        'Select at least one data type to clear.'
      )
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
          ? L('Seçilen tarama verileri temizlendi.', 'Selected browsing data cleared.')
          : L('Temizlenecek veri bulunamadı.', 'No data found to clear.')
    } catch {
      clearStatus = L(
        'Veriler temizlenirken bir hata oluştu.',
        'An error occurred while clearing data.'
      )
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
      allowlistError = L(
        'Geçerli bir alan adı gir (ör. ornek.com).',
        'Enter a valid domain (e.g. example.com).'
      )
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

  let customSearchName = ''
  let customSearchUrl = ''
  let customSearchError = ''
  let customSearchStatus = ''

  let aiProvider: AiProviderMode = 'default'
  let openaiBaseUrl = ''
  let openaiModel = ''
  let openaiApiKeyInput = ''
  let openaiHasApiKey = false
  let openaiModels: string[] = []
  let openaiBusy = false
  let openaiStatusMsg = ''
  let openaiErrorMsg = ''

  type StoredAiProfileRow = {
    id: string
    name: string
    baseUrl: string
    model: string
    hasApiKey: boolean
  }

  let aiProfilesList: StoredAiProfileRow[] = []
  let activeAiProfileId = ''
  let newAiProfileName = ''
  let themeBundleStatus = ''
  let themeBundleError = ''
  let settingsBundleStatus = ''
  let settingsBundleError = ''
  let localVaultFolder = ''
  let localVaultStatus = ''
  let localVaultError = ''
  let exportingHighlights = false

  type CustomAiApi = {
    aiCustomStatus?: () => Promise<{
      provider: AiProviderMode
      baseUrl: string
      model: string
      hasApiKey: boolean
      activeProfileId?: string
      profiles?: StoredAiProfileRow[]
    }>
    aiCustomSave?: (input: {
      provider?: AiProviderMode
      baseUrl?: string
      model?: string
      apiKey?: string
      clearApiKey?: boolean
    }) => Promise<{
      ok: boolean
      error?: string
      status?: {
        provider: AiProviderMode
        baseUrl: string
        model: string
        hasApiKey: boolean
        activeProfileId?: string
        profiles?: StoredAiProfileRow[]
      }
    }>
    aiCustomProfileUpsert?: (input: {
      id?: string
      name: string
      baseUrl: string
      model: string
      apiKey?: string
      clearApiKey?: boolean
      activate?: boolean
    }) => Promise<{
      ok: boolean
      error?: string
      status?: {
        provider: AiProviderMode
        baseUrl: string
        model: string
        hasApiKey: boolean
        activeProfileId?: string
        profiles?: StoredAiProfileRow[]
      }
    }>
    aiCustomProfileActivate?: (profileId: string) => Promise<{
      ok: boolean
      error?: string
      status?: {
        provider: AiProviderMode
        baseUrl: string
        model: string
        hasApiKey: boolean
        activeProfileId?: string
        profiles?: StoredAiProfileRow[]
      }
    }>
    aiCustomProfileDelete?: (profileId: string) => Promise<{
      ok: boolean
      status?: {
        provider: AiProviderMode
        baseUrl: string
        model: string
        hasApiKey: boolean
        activeProfileId?: string
        profiles?: StoredAiProfileRow[]
      }
    }>
    aiCustomFetchModels?: (override?: {
      baseUrl?: string
      apiKey?: string
    }) => Promise<{ ok: boolean; models: string[]; error?: string }>
    aiCustomTest?: (override?: {
      baseUrl?: string
      model?: string
      apiKey?: string
    }) => Promise<{ ok: boolean; models: string[]; message: string }>
    exportSettingsBundle?: () => Promise<{
      ok: boolean
      canceled?: boolean
      filePath?: string
      count?: number
      error?: string
    }>
    importSettingsBundle?: () => Promise<{
      ok: boolean
      canceled?: boolean
      count?: number
      settings?: UserSettings
      error?: string
    }>
    exportThemeBundle?: () => Promise<{
      ok: boolean
      canceled?: boolean
      filePath?: string
      error?: string
    }>
    importThemeBundle?: () => Promise<{
      ok: boolean
      canceled?: boolean
      settings?: UserSettings
      error?: string
    }>
    exportHighlightsToLocalVault?: (urlFilter?: string) => Promise<{
      ok: boolean
      filePath?: string
      count: number
      error?: string
    }>
    getClipperSettings?: () => Promise<{ localFolder?: string }>
    pickClipperFolder?: () => Promise<{ localFolder?: string } | null>
    openClipperFolder?: () => Promise<void>
    focusMainRenderer?: () => void
  }

  const getCustomApi = (): CustomAiApi | undefined =>
    (window as unknown as { api?: CustomAiApi }).api

  const applyOpenAIStatusSnapshot = (status?: {
    provider: AiProviderMode
    baseUrl: string
    model: string
    hasApiKey: boolean
    activeProfileId?: string
    profiles?: StoredAiProfileRow[]
  }) => {
    if (!status) return
    aiProvider = status.provider
    openaiBaseUrl = status.baseUrl
    openaiModel = status.model
    openaiHasApiKey = status.hasApiKey
    activeAiProfileId = status.activeProfileId ?? ''
    aiProfilesList = Array.isArray(status.profiles) ? status.profiles : []
  }

  const refreshOpenAIStatus = async () => {
    try {
      const status = await getCustomApi()?.aiCustomStatus?.()
      applyOpenAIStatusSnapshot(status)
    } catch {
      // quiet
    }
  }

  const refreshLocalVaultFolder = async () => {
    try {
      const cfg = await getCustomApi()?.getClipperSettings?.()
      if (cfg?.localFolder) localVaultFolder = cfg.localFolder
    } catch {
      // quiet
    }
  }

  const handleSaveAsAiProfile = async () => {
    if (openaiBusy) return
    const name = newAiProfileName.trim() || openaiModel.trim() || 'Custom AI'
    openaiBusy = true
    openaiErrorMsg = ''
    openaiStatusMsg = ''
    try {
      const res = await getCustomApi()?.aiCustomProfileUpsert?.({
        name,
        baseUrl: openaiBaseUrl,
        model: openaiModel,
        ...(openaiApiKeyInput.trim() ? { apiKey: openaiApiKeyInput.trim() } : {}),
        activate: true
      })
      if (res?.ok) {
        newAiProfileName = ''
        openaiApiKeyInput = ''
        applyOpenAIStatusSnapshot(res.status)
        openaiStatusMsg = L(
          `“${name}” profili kaydedildi ve etkinleştirildi.`,
          `Profile “${name}” saved and activated.`
        )
      } else {
        openaiErrorMsg = res?.error || L('Profil kaydedilemedi.', 'Could not save profile.')
      }
    } finally {
      openaiBusy = false
    }
  }

  const handleActivateAiProfile = async (id: string) => {
    if (openaiBusy) return
    openaiBusy = true
    openaiErrorMsg = ''
    openaiStatusMsg = ''
    try {
      const res = await getCustomApi()?.aiCustomProfileActivate?.(id)
      if (res?.ok) {
        applyOpenAIStatusSnapshot(res.status)
        openaiStatusMsg = L('AI profili değiştirildi.', 'Switched active AI profile.')
      } else {
        openaiErrorMsg =
          res?.error || L('Profil etkinleştirilemedi.', 'Could not activate profile.')
      }
    } finally {
      openaiBusy = false
    }
  }

  const handleDeleteAiProfile = async (id: string) => {
    if (openaiBusy) return
    openaiBusy = true
    openaiErrorMsg = ''
    openaiStatusMsg = ''
    try {
      const res = await getCustomApi()?.aiCustomProfileDelete?.(id)
      applyOpenAIStatusSnapshot(res?.status)
    } finally {
      openaiBusy = false
    }
  }

  const handleExportThemeBundle = async () => {
    themeBundleStatus = ''
    themeBundleError = ''
    const res = await getCustomApi()?.exportThemeBundle?.()
    if (!res || res.canceled) return
    if (res.ok) {
      themeBundleStatus = L('Tema JSON dosyası kaydedildi.', 'Theme JSON exported.')
    } else {
      themeBundleError = res.error || L('Tema dışa aktarılamadı.', 'Could not export theme.')
    }
  }

  const handleImportThemeBundle = async () => {
    themeBundleStatus = ''
    themeBundleError = ''
    const res = await getCustomApi()?.importThemeBundle?.()
    if (!res || res.canceled) return
    if (res.ok && res.settings) {
      settings = res.settings
      isDarkMode = settings.app_style === 'dark'
      applyColorScheme(settings.app_style || 'light')
      applyThemePreset(settings)
      themeBundleStatus = L('Tema içe aktarıldı ve uygulandı.', 'Theme imported and applied.')
    } else {
      themeBundleError = res.error || L('Tema içe aktarılamadı.', 'Could not import theme.')
    }
  }

  const handleExportSettingsBundle = async () => {
    settingsBundleStatus = ''
    settingsBundleError = ''
    const res = await getCustomApi()?.exportSettingsBundle?.()
    if (!res || res.canceled) return
    if (res.ok) {
      settingsBundleStatus = L(
        `${res.count ?? 0} ayar dışa aktarıldı (parola ve API anahtarları hariç).`,
        `Exported ${res.count ?? 0} settings (passwords and API keys excluded).`
      )
    } else {
      settingsBundleError =
        res.error || L('Ayar paketi dışa aktarılamadı.', 'Could not export settings bundle.')
    }
  }

  const handleImportSettingsBundle = async () => {
    settingsBundleStatus = ''
    settingsBundleError = ''
    const res = await getCustomApi()?.importSettingsBundle?.()
    if (!res || res.canceled) return
    if (res.ok && res.settings) {
      settings = res.settings
      isDarkMode = settings.app_style === 'dark'
      applyColorScheme(settings.app_style || 'light')
      applyThemePreset(settings)
      customSearchName = settings.custom_search_name ?? ''
      customSearchUrl = settings.custom_search_url ?? ''
      void refreshOpenAIStatus()
      settingsBundleStatus = L(
        `${res.count ?? 0} ayar içe aktarıldı ve uygulandı.`,
        `Imported and applied ${res.count ?? 0} settings.`
      )
    } else {
      settingsBundleError =
        res.error || L('Ayar paketi içe aktarılamadı.', 'Could not import settings bundle.')
    }
  }

  const handlePickLocalVaultFolder = async () => {
    localVaultStatus = ''
    localVaultError = ''
    const res = await getCustomApi()?.pickClipperFolder?.()
    if (res?.localFolder) {
      localVaultFolder = res.localFolder
      localVaultStatus = L(
        'Yerel Markdown kasa klasörü güncellendi.',
        'Local Markdown vault folder updated.'
      )
    }
  }

  const handleOpenLocalVaultFolder = async () => {
    await getCustomApi()?.openClipperFolder?.()
  }

  const handleExportHighlightsToVault = async () => {
    if (exportingHighlights) return
    exportingHighlights = true
    localVaultStatus = ''
    localVaultError = ''
    try {
      const res = await getCustomApi()?.exportHighlightsToLocalVault?.()
      if (res?.ok) {
        localVaultStatus = L(
          `${res.count} vurgu yerel kasaya (.md) aktarıldı.`,
          `Exported ${res.count} highlights to local vault (.md).`
        )
      } else {
        localVaultError =
          res?.error || L('Vurgular dışa aktarılamadı.', 'Could not export highlights.')
      }
    } finally {
      exportingHighlights = false
    }
  }

  const applyCustomBangPreset = (preset: { shortcut: string; name: string; template: string }) => {
    newBangShortcut = `@${preset.shortcut}`
    newBangName = preset.name
    newBangTemplate = preset.template
    bangError = ''
  }

  const setAiProviderMode = async (mode: AiProviderMode) => {
    aiProvider = mode
    openaiErrorMsg = ''
    openaiStatusMsg = ''
    if (settings) {
      settings = { ...settings, ai_provider: mode }
    }
    try {
      await getCustomApi()?.aiCustomSave?.({ provider: mode })
    } catch {
      // quiet
    }
  }

  const applyOpenAIPreset = (preset: { baseUrl: string; sampleModel: string }) => {
    openaiBaseUrl = preset.baseUrl
    if (!openaiModel.trim()) openaiModel = preset.sampleModel
    openaiErrorMsg = ''
    openaiStatusMsg = ''
  }

  const handleSaveOpenAIConfig = async () => {
    if (openaiBusy) return
    openaiBusy = true
    openaiErrorMsg = ''
    openaiStatusMsg = ''
    try {
      const res = await getCustomApi()?.aiCustomSave?.({
        provider: aiProvider,
        baseUrl: openaiBaseUrl,
        model: openaiModel,
        ...(openaiApiKeyInput.trim() ? { apiKey: openaiApiKeyInput.trim() } : {})
      })
      if (res?.ok) {
        openaiApiKeyInput = ''
        if (res.status) {
          aiProvider = res.status.provider
          openaiBaseUrl = res.status.baseUrl
          openaiModel = res.status.model
          openaiHasApiKey = res.status.hasApiKey
        }
        openaiStatusMsg = L(
          'OpenAI uyumlu sunucu ayarları kaydedildi.',
          'OpenAI-compatible server settings saved.'
        )
      } else {
        openaiErrorMsg = res?.error || L('Ayarlar kaydedilemedi.', 'Could not save settings.')
      }
    } catch {
      openaiErrorMsg = L('Ayarlar kaydedilemedi.', 'Could not save settings.')
    } finally {
      openaiBusy = false
    }
  }

  const handleClearOpenAIKey = async () => {
    if (openaiBusy) return
    openaiBusy = true
    openaiErrorMsg = ''
    openaiStatusMsg = ''
    try {
      const res = await getCustomApi()?.aiCustomSave?.({ clearApiKey: true })
      if (res?.ok) {
        openaiHasApiKey = false
        openaiStatusMsg = L('API anahtarı kaldırıldı.', 'API key removed.')
      }
    } finally {
      openaiBusy = false
    }
  }

  const handleFetchOpenAIModels = async () => {
    if (openaiBusy) return
    openaiBusy = true
    openaiErrorMsg = ''
    openaiStatusMsg = ''
    try {
      const res = await getCustomApi()?.aiCustomFetchModels?.({
        baseUrl: openaiBaseUrl,
        apiKey: openaiApiKeyInput.trim() || undefined
      })
      if (res?.ok) {
        openaiModels = res.models
        if (res.models.length > 0 && !openaiModel.trim()) {
          openaiModel = res.models[0]
        }
        openaiStatusMsg =
          res.models.length > 0
            ? L(`${res.models.length} model listelendi.`, `Loaded ${res.models.length} models.`)
            : L(
                'Sunucu model listesi boş döndü; model adını elle yazabilirsin.',
                'Server returned no models; enter the model name manually.'
              )
      } else {
        openaiErrorMsg = res?.error || L('Modeller alınamadı.', 'Could not fetch models.')
      }
    } finally {
      openaiBusy = false
    }
  }

  const handleTestOpenAIConnection = async () => {
    if (openaiBusy) return
    openaiBusy = true
    openaiErrorMsg = ''
    openaiStatusMsg = ''
    try {
      const res = await getCustomApi()?.aiCustomTest?.({
        baseUrl: openaiBaseUrl,
        model: openaiModel,
        apiKey: openaiApiKeyInput.trim() || undefined
      })
      if (res?.ok) {
        if (res.models.length > 0) openaiModels = res.models
        openaiStatusMsg = res.message
      } else {
        openaiErrorMsg = res?.message || L('Bağlantı başarısız.', 'Connection failed.')
      }
    } finally {
      openaiBusy = false
    }
  }

  const applyCustomSearchPreset = (preset: { name: string; url: string }) => {
    customSearchName = preset.name
    customSearchUrl = preset.url
    customSearchError = ''
    customSearchStatus = ''
  }

  const handleSaveCustomSearch = () => {
    if (!settings) return
    customSearchError = ''
    customSearchStatus = ''
    const cleanUrl = sanitizeCustomSearchUrl(customSearchUrl)
    if (!cleanUrl) {
      customSearchError = L(
        'Geçerli bir şablon gir: %s içermeli; uzak adresler https://, yerel/LAN (SearXNG) http://localhost:... olabilir.',
        'Enter a valid template containing %s; remote servers require https://, while local/LAN (SearXNG) can use http://localhost:...'
      )
      return
    }
    const cleanName = customSearchName.trim().slice(0, 40) || 'SearXNG'
    customSearchName = cleanName
    customSearchUrl = cleanUrl
    settings = {
      ...settings,
      search_engine: CUSTOM_SEARCH_ENGINE_KEY,
      custom_search_name: cleanName,
      custom_search_url: cleanUrl
    }
    save()
    customSearchStatus = L(
      `${cleanName} varsayılan arama motoru olarak kaydedildi.`,
      `${cleanName} saved as default search engine.`
    )
  }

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
      geminiErrorMsg = L(
        'Lütfen Google AI Studio anahtarınızı yapıştırın.',
        'Please paste your Google AI Studio API key.'
      )
      return
    }
    geminiBusy = true
    try {
      const res = await window.api.aiSummarizeKeySave?.(raw)
      if (res?.ok) {
        geminiKeyInput = ''
        geminiConfigured = true
        geminiStatusMsg = L(
          'Gemini API anahtarı cihazda şifreli olarak kaydedildi.',
          'Gemini API key saved encrypted on this device.'
        )
      } else {
        geminiErrorMsg = res?.error || L('Anahtar kaydedilemedi.', 'Failed to save API key.')
      }
    } catch {
      geminiErrorMsg = L('Anahtar kaydedilemedi.', 'Failed to save API key.')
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
      geminiStatusMsg = L(
        'Gemini anahtarı kaldırıldı. Yerel hızlı özet kullanılmaya devam eder.',
        'Gemini key removed. Local quick summary will continue to be used.'
      )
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
      bangError = L(
        'Geçerli kısa ad gir (ör. doc, tr).',
        'Enter a valid shortcut (e.g. doc, wiki).'
      )
      return
    }
    if (!/^https?:\/\//i.test(template) || !template.includes('%s')) {
      bangError = L(
        'URL şablonu https:// ile başlamalı ve %s içermeli.',
        'URL template must start with https:// and contain %s.'
      )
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

  const applyThemePreset = (source?: Partial<UserSettings> | AppThemeId | unknown) => {
    if (source && typeof source === 'object') {
      const s = source as Partial<UserSettings>
      applyThemeAppearanceToDocument(document, {
        appTheme: s.app_theme,
        accentColor: s.app_accent_color,
        fontPreset: s.app_font_preset
      })
    } else {
      applyThemeAppearanceToDocument(document, {
        appTheme: source,
        accentColor: settings?.app_accent_color,
        fontPreset: settings?.app_font_preset
      })
    }
  }

  const setAppTheme = (theme: AppThemeId) => {
    if (!settings) return
    const next = normalizeAppTheme(theme)
    settings = { ...settings, app_theme: next }
    applyThemePreset(settings)
    save()
  }

  const setAppAccentColor = (raw: string) => {
    if (!settings) return
    const next = sanitizeAccentColor(raw)
    settings = { ...settings, app_accent_color: next }
    applyThemePreset(settings)
    save()
  }

  const setAppFontPreset = (raw: string) => {
    if (!settings) return
    const next: AppFontPreset = normalizeAppFontPreset(raw)
    settings = { ...settings, app_font_preset: next }
    applyThemePreset(settings)
    save()
  }

  const setReaderFontScale = (raw: string | number) => {
    if (!settings) return
    const next = normalizeReaderFontScale(raw)
    settings = { ...settings, reader_font_scale: next }
    save()
  }

  const replayIntroTour = () => {
    if (!settings) return
    settings = { ...settings, intro_completed: false }
    save()
    getCustomApi()?.focusMainRenderer?.()
  }

  const getDeskConfig = (): NormalizedDeskCustomization =>
    normalizeDeskCustomization(settings?.desk_customization)

  const updateDeskToolbar = (
    updater: (prev: NormalizedDeskCustomization) => NormalizedDeskCustomization
  ) => {
    if (!settings) return
    const next = normalizeDeskCustomization(updater(getDeskConfig()))
    settings = { ...settings, desk_customization: next }
    save()
  }

  const applyToolbarPreset = (kind: 'minimal' | 'standard' | 'full') => {
    updateDeskToolbar((prev) =>
      kind === 'minimal'
        ? applyMinimalToolbarPreset(prev)
        : kind === 'full'
          ? applyFullToolbarPreset(prev)
          : resetDeskCustomization()
    )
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

  const getTabSleepOptions = (lang: AppLanguage) =>
    [
      { value: 0, label: pickLang('Kapalı', 'Off', lang) },
      { value: 15, label: pickLang('15 dakika', '15 minutes', lang) },
      { value: 30, label: pickLang('30 dakika', '30 minutes', lang) },
      { value: 60, label: pickLang('60 dakika', '60 minutes', lang) }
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
      sleepAllowError = L(
        'Geçerli bir alan adı gir (ör. meet.google.com).',
        'Enter a valid domain (e.g. meet.google.com).'
      )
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
    const initialLang = normalizeAppLanguage(settings.app_language)
    setAppLanguage(initialLang)
    document.title = pickLang('Ayarlar — Nitorel Surf', 'Settings — Nitorel Surf', initialLang)
    isDarkMode = settings.app_style === 'dark'
    applyColorScheme(settings.app_style || 'light')
    applyThemePreset(settings)
    customSearchName = settings.custom_search_name ?? ''
    customSearchUrl = settings.custom_search_url ?? ''

    window.api.onUserConfigSettingsChange((next: UserSettings) => {
      settings = next
      if (next.app_language) {
        const nextLang = normalizeAppLanguage(next.app_language)
        setAppLanguage(nextLang)
        document.title = pickLang('Ayarlar — Nitorel Surf', 'Settings — Nitorel Surf', nextLang)
      }
      isDarkMode = next.app_style === 'dark'
      applyColorScheme(next.app_style || 'light')
      applyThemePreset(next)
    })

    const info = await window.api.getAppInfo()
    version = info?.version ?? ''
    void refreshPermissions()
    void refreshGeminiKeyStatus()
    void refreshOpenAIStatus()
    void refreshLocalVaultFolder()
    void checkUpdates(true)
  })
</script>

<main class:mac={isMac()}>
  <nav class="rail">
    <div class="rail-brand">
      <img src={appIcon} alt="" />
      <div>
        <strong>Nitorel Surf</strong>
        <span>{L('Ayarlar', 'Settings')}</span>
      </div>
    </div>

    <div class="rail-tabs" role="tablist" aria-orientation="vertical">
      {#each getTabs(currentLang) as tab (tab.id)}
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
              title={L(
                `Yeni sürüm hazır: ${updateStatus.latest}`,
                `New version available: ${updateStatus.latest}`
              )}
              aria-label={L(
                `Yeni sürüm hazır: ${updateStatus.latest}`,
                `New version available: ${updateStatus.latest}`
              )}
            ></span>
          {/if}
        </button>
      {/each}
    </div>

    {#if version || updateStatus?.available}
      <div class="rail-foot">
        {#if version}<span>{L(`Sürüm ${version}`, `Version ${version}`)}</span>{/if}
        {#if updateStatus?.available}
          <button
            type="button"
            class="rail-update-pill"
            data-settings-update-indicator
            title={L(
              `Yeni sürüm hazır: ${updateStatus.latest}`,
              `New version available: ${updateStatus.latest}`
            )}
            on:click={() => activeTab.set('general')}
          >
            <span class="rail-update-dot" aria-hidden="true"></span>
            <span>{L(`Yeni: ${updateStatus.latest}`, `New: ${updateStatus.latest}`)}</span>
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
          <p>
            {L(
              "Hesap, Marks'a ekle ve Markdown kaydı.",
              'Account, Add to Marks, and Markdown clipping.'
            )}
          </p>
        </header>
        <NitorelSettings />
      </article>
    {:else if $activeTab === 'extensions'}
      <article class="page">
        <header class="page-head">
          <h2>{L('Chrome Eklentileri', 'Chrome Extensions')}</h2>
          <p>
            {L(
              'Chrome Web Mağazası’ndan CRX3 doğrulamalı eklenti kurulumu ve yönetimi.',
              'Install and manage CRX3-verified extensions from the Chrome Web Store.'
            )}
          </p>
        </header>
        <ChromeExtensionsSettings />
      </article>
    {:else if $activeTab === 'passwords'}
      <article class="page">
        <header class="page-head">
          <h2>{L('Şifreler ve Geçiş', 'Passwords & Migration')}</h2>
          <p>
            {L(
              'Başka tarayıcıdan aktarım, şifreli yerel şifre kasası ve yerel iletişim profili.',
              'Import from another browser, encrypted local password vault, and local contact profile.'
            )}
          </p>
        </header>
        <PasswordsAndMigrationSettings {settings} onUpdateSettings={updateSettingsPatch} />
      </article>
    {:else if $activeTab === 'privacy'}
      <article class="page">
        <header class="page-head">
          <h2>{L('Gizlilik', 'Privacy')}</h2>
          <p>
            {L(
              'Tarama verileri, site izinleri ve site bazlı reklam engelleyici istisnaları.',
              'Browsing data, site permissions, and per-site ad blocker exceptions.'
            )}
          </p>
        </header>

        {#if settings}
          <section class="card">
            <h3>{L('Bağlantı güvenliği', 'Connection security')}</h3>
            <label class="row">
              <span class="row-text">
                <strong>{L('Yalnızca HTTPS modu (HTTPS-Only)', 'HTTPS-Only mode')}</strong>
                <small>
                  {L(
                    'Şifrelenmemiş HTTP adreslerini otomatik olarak HTTPS’e yükseltir; yerel ağ (localhost) adresleri etkilenmez.',
                    'Automatically upgrades unencrypted HTTP addresses to HTTPS; local network (localhost) addresses are unaffected.'
                  )}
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
                <strong>{L('Önce HTTPS dene', 'Try HTTPS first')}</strong>
                <small>
                  {L(
                    'HTTP adreslerini önce HTTPS ile açar; site HTTPS desteklemiyorsa HTTP’ye geri döner. Yerel ağ adresleri etkilenmez.',
                    'Opens HTTP addresses over HTTPS first and falls back to HTTP if the site does not support HTTPS. Local network addresses are unaffected.'
                  )}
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
                <strong>
                  {L(
                    'Kimlik avı ve zararlı indirme uyarısı',
                    'Phishing and malicious download warnings'
                  )}
                </strong>
                <small>
                  {L(
                    'Bilinen sahte giriş sayfalarını ve zararlı yazılım dağıtan adresleri açmadan önce uyarır. Listeler (malware-filter: phishing-filter, urlhaus-filter) günde bir indirilir; ziyaret ettiğin adresler hiçbir yere gönderilmez.',
                    'Warns before opening known fake login pages and malware-distributing URLs. Lists (malware-filter: phishing-filter, urlhaus-filter) update daily; sites you visit are never sent anywhere.'
                  )}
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
                <strong>
                  {L(
                    'Bağlantılardaki takip parametrelerini temizle',
                    'Strip tracking parameters from links'
                  )}
                </strong>
                <small>
                  {L(
                    'utm_source, fbclid, gclid gibi tıklama ve kampanya izleyicilerini sayfa açılmadan adresten siler. Kaydettiğin bağlantılar da temiz kalır.',
                    'Removes click and campaign trackers such as utm_source, fbclid, and gclid before opening pages. Links you save stay clean too.'
                  )}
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
                  <strong>{L('Sistem proxy’sini kullan', 'Use system proxy')}</strong>
                  <small>
                    {L(
                      'Varsayılan olarak Surf doğrudan bağlanır, çünkü bozuk bir sistem proxy’si her sayfayı açılmaz yapar. Şirket ağı gibi proxy gereken yerlerde aç. Yeniden başlatınca geçerli olur.',
                      'By default Surf connects directly, since a broken system proxy can prevent any page from loading. Enable this on networks that require a proxy. Takes effect after restart.'
                    )}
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
          <h3>{L('Tarama verilerini temizle', 'Clear browsing data')}</h3>

          <label class="row">
            <span class="row-text">
              <strong>{L('Önbellek', 'Cache')}</strong>
              <small>
                {L(
                  'Önbelleğe alınmış görsel ve sayfa dosyalarını siler. Oturumların korunur.',
                  'Deletes cached images and page files. Your sign-in sessions are kept.'
                )}
              </small>
            </span>
            <input type="checkbox" class="switch" bind:checked={clearCacheOpt} />
          </label>

          <label class="row">
            <span class="row-text">
              <strong>{L('Çerezler ve oturumlar', 'Cookies and sessions')}</strong>
              <small>
                {L(
                  'Çoğu web sitesindeki oturumundan çıkış yapılır.',
                  'Signs you out of most websites.'
                )}
              </small>
            </span>
            <input type="checkbox" class="switch" bind:checked={clearCookiesOpt} />
          </label>

          <label class="row">
            <span class="row-text">
              <strong>
                {L(
                  'Site depolama (LocalStorage, IndexedDB, Service Worker)',
                  'Site storage (LocalStorage, IndexedDB, Service Workers)'
                )}
              </strong>
              <small>
                {L(
                  'Web uygulamalarının tarayıcıda tuttuğu yerel verileri temizler.',
                  'Clears local data stored by web apps in the browser.'
                )}
              </small>
            </span>
            <input type="checkbox" class="switch" bind:checked={clearStorageOpt} />
          </label>

          <label class="row">
            <span class="row-text">
              <strong>{L('Kayıtlı site izinleri', 'Saved site permissions')}</strong>
              <small>
                {L(
                  'Hatırlanan kamera, mikrofon, bildirim ve konum kararlarını sıfırlar.',
                  'Resets remembered camera, microphone, notification, and location decisions.'
                )}
              </small>
            </span>
            <input type="checkbox" class="switch" bind:checked={clearPermsOpt} />
          </label>

          <div class="privacy-actions">
            <button class="btn primary" disabled={clearingData} on:click={handleClearBrowsingData}>
              {clearingData
                ? L('Temizleniyor…', 'Clearing…')
                : L('Seçilenleri Temizle', 'Clear Selected')}
            </button>
            {#if clearStatus}
              <span class="status-note">{clearStatus}</span>
            {/if}
          </div>
        </section>

        <section class="card">
          <div class="card-head-row">
            <h3>{L('Site izinleri', 'Site permissions')}</h3>
            {#if storedPermissions.length > 0}
              <button class="btn" on:click={handleClearAllPermissions}>
                {L('Tümünü sıfırla', 'Reset all')}
              </button>
            {/if}
          </div>

          {#if !permissionsLoaded}
            <p class="muted">{L('İzinler yükleniyor…', 'Loading permissions…')}</p>
          {:else if storedPermissions.length === 0}
            <p class="muted">
              {L(
                'Henüz hatırlanan site izni yok. Kamera, mikrofon, konum veya bildirim sorulduğunda "Bu kararı hatırla" dersen burada listelenir.',
                'No remembered site permissions yet. When prompted for camera, microphone, location, or notifications, choosing "Remember this decision" will list it here.'
              )}
            </p>
          {:else}
            <ul class="privacy-list">
              {#each storedPermissions as item (`${item.sessionId}:${item.origin}:${item.permission}`)}
                <li>
                  <div class="perm-info">
                    <strong>{item.origin}</strong>
                    <small>{formatPermissionLabel(item.permission, currentLang)}</small>
                  </div>
                  <div class="perm-right">
                    <span class="perm-pill" class:allowed={item.allowed}>
                      {item.allowed ? L('İzinli', 'Allowed') : L('Engelli', 'Blocked')}
                    </span>
                    <button class="btn small" on:click={() => handleRevokePermission(item)}>
                      {L('Kaldır', 'Remove')}
                    </button>
                  </div>
                </li>
              {/each}
            </ul>
          {/if}
        </section>

        {#if settings}
          <section class="card">
            <h3>{L('Reklam engelleyici site istisnaları', 'Ad blocker site exceptions')}</h3>
            <p class="muted">
              {L(
                'Reklam engelleyicinin bozduğu siteleri buradan veya adres çubuğundaki kalkan düğmesinden istisna listesine ekleyebilirsin.',
                'Add sites broken by the ad blocker here or from the shield button in the address bar.'
              )}
            </p>

            <form class="allowlist-form" on:submit|preventDefault={handleAddAllowlistDomain}>
              <input
                type="text"
                class="search"
                placeholder={L('ornek.com', 'example.com')}
                bind:value={newAllowlistDomain}
              />
              <button type="submit" class="btn">{L('Ekle', 'Add')}</button>
            </form>
            {#if allowlistError}
              <p class="error-note">{allowlistError}</p>
            {/if}

            {#if (settings.adblock_allowlist ?? []).length === 0}
              <p class="muted">
                {L('Henüz özel istisna eklenmedi.', 'No custom exceptions added yet.')}
              </p>
            {:else}
              <ul class="privacy-list">
                {#each settings.adblock_allowlist ?? [] as host (host)}
                  <li>
                    <strong>{host}</strong>
                    <button class="btn small" on:click={() => handleRemoveAllowlistDomain(host)}>
                      {L('Kaldır', 'Remove')}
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
          <h2>{L('Genel', 'General')}</h2>
          <p>{L('Görünüm, performans ve arama.', 'Appearance, performance, and search.')}</p>
        </header>

        {#if settings}
          <section class="card">
            <h3>{t('settings.language.title', undefined, currentLang)}</h3>
            <p class="muted">{t('settings.language.desc', undefined, currentLang)}</p>

            <label class="row">
              <span class="row-text">
                <strong>{t('settings.language.label', undefined, currentLang)}</strong>
                <small>Türkçe · English</small>
              </span>
              <select
                data-settings-app-language
                value={normalizeAppLanguage(settings.app_language, currentLang)}
                on:change={(e) => setAppLanguageSetting(e.currentTarget.value)}
              >
                <option value="tr">Türkçe</option>
                <option value="en">English</option>
              </select>
            </label>
          </section>

          <section class="card">
            <h3>{L('Görünüm ve performans', 'Appearance & performance')}</h3>

            <label class="row">
              <span class="row-text">
                <strong>{L('Koyu tema', 'Dark theme')}</strong>
                <small>
                  {L('Uygulamayı koyu görünümde kullan.', 'Use the app in dark appearance.')}
                </small>
              </span>
              <input
                type="checkbox"
                class="switch"
                checked={isDarkMode}
                on:change={(e) => setDarkMode(e.currentTarget.checked)}
              />
            </label>

            <div class="theme-picker-block" data-settings-theme-presets>
              <span class="row-text">
                <strong>{L('Tema paleti', 'Theme palette')}</strong>
                <small>
                  {L(
                    'Tüm temalar hem açık hem koyu görünümle uyumlu çalışır.',
                    'All themes work seamlessly in both light and dark modes.'
                  )}
                </small>
              </span>
              <div class="theme-grid">
                {#each APP_THEME_PRESETS as preset (preset.id)}
                  {@const preview = isDarkMode ? preset.darkPreview : preset.lightPreview}
                  <button
                    type="button"
                    class="theme-card"
                    class:active={normalizeAppTheme(settings.app_theme) === preset.id}
                    data-settings-theme={preset.id}
                    on:click={() => setAppTheme(preset.id)}
                  >
                    <span
                      class="theme-swatch"
                      style="background: {preview.bg}; border-color: {preview.ink}"
                    >
                      <span style="background: {preview.accent}"></span>
                    </span>
                    <span class="theme-meta">
                      <strong>{L(preset.labelTr, preset.labelEn)}</strong>
                      <small>{L(preset.descTr, preset.descEn)}</small>
                    </span>
                  </button>
                {/each}
              </div>
            </div>

            <div class="row" data-settings-accent-row>
              <span class="row-text">
                <strong>{L('Özel vurgu rengi', 'Custom accent color')}</strong>
                <small>
                  {L(
                    'Seçili temanın üzerine kendi aksan rengini uygula veya sıfırla.',
                    'Override the active theme accent color or reset to default.'
                  )}
                </small>
              </span>
              <div class="accent-controls">
                {#each ACCENT_COLOR_SWATCHES as swatch (swatch)}
                  <button
                    type="button"
                    class="accent-dot"
                    class:active={sanitizeAccentColor(settings.app_accent_color) === swatch}
                    style="background: {swatch}"
                    title={swatch}
                    aria-label={swatch}
                    on:click={() => setAppAccentColor(swatch)}
                  ></button>
                {/each}
                <input
                  type="color"
                  class="accent-color-input"
                  value={sanitizeAccentColor(settings.app_accent_color) || '#c9853e'}
                  on:input={(e) => setAppAccentColor(e.currentTarget.value)}
                />
                {#if sanitizeAccentColor(settings.app_accent_color)}
                  <button type="button" class="btn small" on:click={() => setAppAccentColor('')}>
                    {L('Sıfırla', 'Reset')}
                  </button>
                {/if}
              </div>
            </div>

            <label class="row">
              <span class="row-text">
                <strong>{L('Arayüz ve okuyucu yazı tipi', 'UI & reader font family')}</strong>
                <small>
                  {L(
                    'Tarayıcı arayüzü ve Okuyucu Modu için yazı tipi ailesi.',
                    'Font family used across the interface and Reader Mode.'
                  )}
                </small>
              </span>
              <select
                data-settings-font-preset
                value={normalizeAppFontPreset(settings.app_font_preset)}
                on:change={(e) => setAppFontPreset(e.currentTarget.value)}
              >
                {#each APP_FONT_PRESETS as f (f.id)}
                  <option value={f.id}>{L(f.labelTr, f.labelEn)}</option>
                {/each}
              </select>
            </label>

            <label class="row">
              <span class="row-text">
                <strong>{L('Okuyucu Modu yazı boyutu', 'Reader Mode font scale')}</strong>
                <small>
                  {L(
                    'Alt+R ile açılan Okuyucu Modu’nun başlangıç metin ölçeği.',
                    'Default text scale when opening Reader Mode (Alt+R).'
                  )}
                </small>
              </span>
              <select
                data-settings-reader-scale
                value={String(normalizeReaderFontScale(settings.reader_font_scale))}
                on:change={(e) => setReaderFontScale(e.currentTarget.value)}
              >
                {#each READER_FONT_SCALES as sc (sc)}
                  <option value={String(sc)}>{Math.round(sc * 100)}%</option>
                {/each}
              </select>
            </label>

            <div class="row" data-settings-theme-io>
              <span class="row-text">
                <strong
                  >{L('Tema paylaş / yedekle (.json)', 'Export / import theme (.json)')}</strong
                >
                <small>
                  {L(
                    'Tema, koyu mod, aksan rengi ve yazı tipini JSON dosyası olarak kaydet veya yükle.',
                    'Save or load theme palette, dark mode, accent color, and typography as JSON.'
                  )}
                </small>
              </span>
              <div class="preset-btn-row">
                <button
                  type="button"
                  class="btn small"
                  on:click={() => void handleExportThemeBundle()}
                >
                  {L('Dışa aktar', 'Export')}
                </button>
                <button
                  type="button"
                  class="btn small"
                  on:click={() => void handleImportThemeBundle()}
                >
                  {L('İçe aktar', 'Import')}
                </button>
              </div>
            </div>
            {#if themeBundleError}
              <p class="error-note">{themeBundleError}</p>
            {:else if themeBundleStatus}
              <p class="status-note">{themeBundleStatus}</p>
            {/if}

            <div class="row">
              <span class="row-text">
                <strong>{L('Başlangıç tanıtım turu', 'Welcome intro tour')}</strong>
                <small>
                  {L(
                    'Surf’ün felsefesini, üst çubuk düğmelerini ve hızlı kurulum seçeneklerini tekrar gör.',
                    'Revisit Surf’s philosophy, top bar button guide, and quick setup presets.'
                  )}
                </small>
              </span>
              <button
                type="button"
                class="btn small"
                data-settings-replay-intro
                on:click={replayIntroTour}
              >
                {L('Tanıtımı aç', 'Open tour')}
              </button>
            </div>

            <label class="row">
              <span class="row-text">
                <strong>{L('Sekme düzeni', 'Tab layout')}</strong>
                <small>
                  {L(
                    'Dikey (sol kenar çubuğu) veya yatay (üst çubuk) sekme görünümü · Ctrl+Shift+O.',
                    'Vertical (left sidebar) or horizontal (top bar) tab layout · Ctrl+Shift+O.'
                  )}
                </small>
              </span>
              <select
                data-settings-tabs-orientation
                value={settings.tabs_orientation === 'horizontal' ? 'horizontal' : 'vertical'}
                on:change={(e) => setTabsOrientation(e.currentTarget.value)}
              >
                <option value="vertical">{L('Dikey (solda)', 'Vertical (left)')}</option>
                <option value="horizontal">{L('Yatay (üstte)', 'Horizontal (top)')}</option>
              </select>
            </label>

            <label class="row">
              <span class="row-text">
                <strong>{L('Yer imi çubuğu', 'Bookmarks bar')}</strong>
                <small>
                  {L(
                    'Klasörlere ve sabit bağlantılara hızlı erişim çubuğu.',
                    'Quick access bar for folders and pinned links.'
                  )}
                </small>
              </span>
              <select
                data-settings-bookmarks-bar-mode
                value={settings.desk_customization?.bookmarks_bar_mode ?? 'horizontal'}
                on:change={(e) => setBookmarksBarMode(e.currentTarget.value)}
              >
                <option value="horizontal">{L('Yatay sekmelerde', 'With horizontal tabs')}</option>
                <option value="always">{L('Her zaman göster', 'Always show')}</option>
                <option value="off">{L('Gizle', 'Hide')}</option>
              </select>
            </label>

            <label class="row">
              <span class="row-text">
                <strong>{L('Bellek tasarrufu', 'Memory saver')}</strong>
                <small>
                  {L(
                    'Sıcak sekme ve menü havuzlarını yalnız gerektiğinde hazırlar, etkin olmayan sekme önizlemelerini bırakır ve boşta kalan sekmeleri güvenle uyutur.',
                    'Prepares warm tab and menu pools only when needed, releases inactive tab previews, and safely puts idle tabs to sleep.'
                  )}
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
                <strong>{L('Sekme uyutma süresi', 'Tab sleep timeout')}</strong>
                <small>
                  {L(
                    'Bellek tasarrufu açıkken dokunulmayan arka plan sekmelerini uyutup belleği boşaltır; tıklayınca geçmişiyle uyanır. Sabit, sesli, form yazılan, indirme veya AI aktif sekmeler korunur.',
                    'When memory saver is on, puts untouched background tabs to sleep to free memory; clicking wakes them with full history. Pinned, audio, form-editing, downloading, and AI-active tabs are protected.'
                  )}
                </small>
              </span>
              <select
                value={String(settings.tab_sleep_minutes ?? 30)}
                disabled={!settings.memory_saver}
                on:change={(e) => setTabSleepMinutes(e.currentTarget.value)}
              >
                {#each getTabSleepOptions(currentLang) as opt (opt.value)}
                  <option value={String(opt.value)}>{opt.label}</option>
                {/each}
              </select>
            </label>

            <div class="sleep-allowlist" data-settings-sleep-allowlist>
              <span class="row-text">
                <strong>{L('Hiç uyutulmayacak siteler', 'Sites that never sleep')}</strong>
                <small>
                  {L(
                    'E-posta, toplantı veya mesajlaşma sitelerini burada tutabilir ya da sekme sağ tık menüsünden ekleyebilirsin.',
                    'Keep email, meeting, or messaging sites here, or add them from a tab’s right-click menu.'
                  )}
                </small>
              </span>
              <form class="allowlist-form" on:submit|preventDefault={handleAddSleepAllowHost}>
                <input
                  type="text"
                  class="search"
                  placeholder="mail.google.com"
                  bind:value={newSleepAllowHost}
                />
                <button type="submit" class="btn">{L('Ekle', 'Add')}</button>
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
                        {L('Kaldır', 'Remove')}
                      </button>
                    </li>
                  {/each}
                </ul>
              {/if}
            </div>
            <label class="row">
              <span class="row-text">
                <strong>{L('Yazım denetimi', 'Spell check')}</strong>
                <small>
                  {L(
                    'Web formlarında Türkçe ve İngilizce yazım denetimini etkinleştirir (sağ tıkla düzeltme önerileri).',
                    'Enables Turkish and English spell checking in web forms (right-click for suggestions).'
                  )}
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
                <strong>
                  {L(
                    'İndirilenleri İndirilenler klasörüne de kaydet',
                    'Also save downloads to Downloads folder'
                  )}
                </strong>
                <small>
                  {L(
                    'Açıkken dosya indirirken kayıt konumu sorulur ve seçtiğin klasöre de kaydedilir.',
                    'When enabled, asks where to save downloaded files and saves a copy to your chosen folder.'
                  )}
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
                <strong>
                  {L('Otomatik Picture-in-Picture (PiP)', 'Automatic Picture-in-Picture (PiP)')}
                </strong>
                <small>
                  {L(
                    'Video oynatan sekmeden ayrıldığında videoyu küçük yüzen pencerede sürdürmeyi dener.',
                    'Attempts to continue playing video in a small floating window when you switch away from its tab.'
                  )}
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
                <strong>
                  {L(
                    'Sayfa içi bağlantıları açılır pencerede (Glance) aç',
                    'Open in-page links in a popup preview (Glance)'
                  )}
                </strong>
                <small>
                  {L(
                    'Makale içi dış bağlantıları ve yeni sekme bağlantılarını açılır önizleme penceresinde açar; tek tıkla yeni sekmeye taşıyabilirsin.',
                    'Opens external links in articles and new-tab links in a popup preview; promote to a full tab in one click.'
                  )}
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

          <section class="card" data-settings-toolbar-card>
            <div class="card-head-row">
              <div>
                <h3>{L('Üst çubuk ve sadelik', 'Top bar & simplicity')}</h3>
                <p class="muted">
                  {L(
                    'Kullanmadığın düğmeleri gizleyip sade bir arayüz oluştur. Gizli araçlar kısayollarla çalışmaya devam eder.',
                    'Hide buttons you do not use for a cleaner bar. Hidden tools remain available via keyboard shortcuts.'
                  )}
                </p>
              </div>
            </div>

            <div class="preset-btn-row">
              <button
                type="button"
                class="btn small"
                data-settings-toolbar-minimal
                on:click={() => applyToolbarPreset('minimal')}
              >
                {L('Sade (Minimal)', 'Minimal')}
              </button>
              <button
                type="button"
                class="btn small"
                on:click={() => applyToolbarPreset('standard')}
              >
                {L('Dengeli (Varsayılan)', 'Balanced (Default)')}
              </button>
              <button
                type="button"
                class="btn small"
                data-settings-toolbar-full
                on:click={() => applyToolbarPreset('full')}
              >
                {L('Tam Araç Çubuğu', 'Full Toolbar')}
              </button>
            </div>

            {#if settings}
              {@const desk = normalizeDeskCustomization(settings.desk_customization)}
              <div class="toolbar-toggle-grid">
                <label class="row compact">
                  <span class="row-text">
                    <strong>{L('Okuyucu Modu (Alt+R)', 'Reader Mode (Alt+R)')}</strong>
                  </span>
                  <input
                    type="checkbox"
                    class="switch"
                    checked={desk.toolbar_reader_mode}
                    on:change={(e) =>
                      updateDeskToolbar((p) => ({
                        ...p,
                        toolbar_reader_mode: e.currentTarget.checked
                      }))}
                  />
                </label>

                <label class="row compact">
                  <span class="row-text">
                    <strong
                      >{L('Ekran Görüntüsü (Ctrl+Shift+1)', 'Screenshot (Ctrl+Shift+1)')}</strong
                    >
                  </span>
                  <input
                    type="checkbox"
                    class="switch"
                    checked={desk.toolbar_screenshot}
                    on:change={(e) =>
                      updateDeskToolbar((p) => ({
                        ...p,
                        toolbar_screenshot: e.currentTarget.checked
                      }))}
                  />
                </label>

                <label class="row compact">
                  <span class="row-text">
                    <strong
                      >{L('Şifre Kasası (Ctrl+Shift+L)', 'Password Vault (Ctrl+Shift+L)')}</strong
                    >
                  </span>
                  <input
                    type="checkbox"
                    class="switch"
                    checked={desk.toolbar_password_vault}
                    on:change={(e) =>
                      updateDeskToolbar((p) => ({
                        ...p,
                        toolbar_password_vault: e.currentTarget.checked
                      }))}
                  />
                </label>

                <label class="row compact">
                  <span class="row-text">
                    <strong>{L('Yer İmlerine Ekle', 'Save to Bookmarks')}</strong>
                  </span>
                  <input
                    type="checkbox"
                    class="switch"
                    checked={desk.toolbar_bookmarks_save}
                    on:change={(e) =>
                      updateDeskToolbar((p) => ({
                        ...p,
                        toolbar_bookmarks_save: e.currentTarget.checked
                      }))}
                  />
                </label>

                <label class="row compact">
                  <span class="row-text">
                    <strong>{L('Chrome Eklentileri (yapboz)', 'Chrome Extensions (puzzle)')}</strong
                    >
                  </span>
                  <input
                    type="checkbox"
                    class="switch"
                    checked={desk.toolbar_extensions}
                    on:change={(e) =>
                      updateDeskToolbar((p) => ({
                        ...p,
                        toolbar_extensions: e.currentTarget.checked
                      }))}
                  />
                </label>

                <label class="row compact">
                  <span class="row-text">
                    <strong>{L('Sor (Yan sohbet)', 'Ask (Side chat)')}</strong>
                  </span>
                  <input
                    type="checkbox"
                    class="switch"
                    checked={desk.toolbar_nito}
                    on:change={(e) =>
                      updateDeskToolbar((p) => ({ ...p, toolbar_nito: e.currentTarget.checked }))}
                  />
                </label>

                <label class="row compact">
                  <span class="row-text">
                    <strong>{L('GitHub paneli', 'GitHub panel')}</strong>
                  </span>
                  <input
                    type="checkbox"
                    class="switch"
                    checked={desk.toolbar_github}
                    on:change={(e) =>
                      updateDeskToolbar((p) => ({
                        ...p,
                        toolbar_github: e.currentTarget.checked
                      }))}
                  />
                </label>

                <label class="row compact">
                  <span class="row-text">
                    <strong>{L('Feedcrumb okuyucu', 'Feedcrumb reader')}</strong>
                  </span>
                  <input
                    type="checkbox"
                    class="switch"
                    checked={desk.toolbar_feedcrumb}
                    on:change={(e) =>
                      updateDeskToolbar((p) => ({
                        ...p,
                        toolbar_feedcrumb: e.currentTarget.checked
                      }))}
                  />
                </label>

                <label class="row compact">
                  <span class="row-text">
                    <strong>{L('Marks Yeni Yazı', 'Marks New Post')}</strong>
                  </span>
                  <input
                    type="checkbox"
                    class="switch"
                    checked={desk.toolbar_marks_writings}
                    on:change={(e) =>
                      updateDeskToolbar((p) => ({
                        ...p,
                        toolbar_marks_writings: e.currentTarget.checked
                      }))}
                  />
                </label>

                <label class="row compact">
                  <span class="row-text">
                    <strong>{L('Haftalık Ajanda', 'Weekly Agenda')}</strong>
                  </span>
                  <input
                    type="checkbox"
                    class="switch"
                    checked={desk.toolbar_agenda}
                    on:change={(e) =>
                      updateDeskToolbar((p) => ({
                        ...p,
                        toolbar_agenda: e.currentTarget.checked
                      }))}
                  />
                </label>
              </div>
            {/if}
          </section>

          <section class="card">
            <h3>{L('Arama', 'Search')}</h3>
            <label class="row">
              <span class="row-text">
                <strong>{L('Varsayılan arama motoru', 'Default search engine')}</strong>
                <small>
                  {L(
                    'Adres çubuğuna yazılan aramalar bu motorla açılır.',
                    'Searches typed in the address bar open with this engine.'
                  )}
                </small>
              </span>
              <select
                data-settings-search-engine
                value={settings.search_engine}
                on:change={(e) => setSearchEngine(e.currentTarget.value)}
              >
                {#each searchEngines as engine (engine.key)}
                  <option value={engine.key}>{engineLabel(engine.key)}</option>
                {/each}
                <option value={CUSTOM_SEARCH_ENGINE_KEY}>
                  {L(
                    'Özel / SearXNG (Yerel veya kendi sunucun)',
                    'Custom / SearXNG (Local or self-hosted)'
                  )}
                </option>
              </select>
            </label>

            {#if settings.search_engine === CUSTOM_SEARCH_ENGINE_KEY}
              <div class="custom-search-box" data-settings-custom-search>
                <p class="muted">
                  {L(
                    'Yerel SearXNG (ör. http://localhost:8080/search?q=%s) veya kendi arama motorunu tanımla. Arama terimi %s yerine eklenir.',
                    'Configure a local SearXNG instance (e.g. http://localhost:8080/search?q=%s) or any custom search engine. Your query replaces %s.'
                  )}
                </p>
                <div class="bang-chips">
                  {#each CUSTOM_SEARCH_PRESETS as preset (preset.url)}
                    <button
                      type="button"
                      class="preset-chip-btn"
                      on:click={() => applyCustomSearchPreset(preset)}
                    >
                      {preset.name}
                    </button>
                  {/each}
                </div>
                <form class="custom-search-form" on:submit|preventDefault={handleSaveCustomSearch}>
                  <input
                    type="text"
                    class="search short"
                    placeholder={L('Ad (ör. SearXNG)', 'Name (e.g. SearXNG)')}
                    bind:value={customSearchName}
                  />
                  <input
                    type="text"
                    class="search"
                    placeholder="http://localhost:8080/search?q=%s"
                    bind:value={customSearchUrl}
                  />
                  <button type="submit" class="btn primary">{L('Kaydet', 'Save')}</button>
                </form>
                {#if customSearchError}
                  <p class="error-note">{customSearchError}</p>
                {:else if customSearchStatus}
                  <p class="status-note">{customSearchStatus}</p>
                {/if}
              </div>
            {/if}

            <label class="row">
              <span class="row-text">
                <strong>{L('Yazarken arama önerileri', 'Search suggestions as you type')}</strong>
                <small>
                  {L(
                    'Açıksa adres çubuğuna yazdıkların, öneri almak için yazarken arama motoruna gönderilir. Şimdilik yalnız Google öneri sunar; başka motorda hiçbir şey gönderilmez.',
                    'When enabled, what you type in the address bar is sent to your search engine for suggestions. Currently only Google provides suggestions; nothing is sent for other engines.'
                  )}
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
              <strong>{L('Arama kısayolları (Bang’ler)', 'Search shortcuts (Bangs)')}</strong>
              <small class="muted">
                {#if currentLang === 'en'}
                  Type <code>@gh electron</code>, <code>@yt lo-fi</code>,
                  <code>@mdn fetch</code>, <code>@w ottoman</code>, or <code>@arch hyprland</code>
                  in the address bar to search that site directly.
                {:else}
                  Adres çubuğuna <code>@gh electron</code>, <code>@yt lo-fi</code>,
                  <code>@mdn fetch</code>, <code>@w osmanlı</code>, <code>@arch hyprland</code> gibi
                  yazarak doğrudan o sitede arayabilirsin.
                {/if}
              </small>
              <div class="bang-chips">
                {#each BUILT_IN_SEARCH_BANGS.slice(0, 9) as b (b.shortcut)}
                  <span class="bang-chip">@{b.shortcut} · {b.name}</span>
                {/each}
              </div>

              <div class="bang-chips">
                {#each CUSTOM_BANG_PRESETS as preset (preset.shortcut)}
                  <button
                    type="button"
                    class="preset-chip-btn"
                    on:click={() => applyCustomBangPreset(preset)}
                  >
                    + @{preset.shortcut} · {preset.name}
                  </button>
                {/each}
              </div>

              <form class="bang-form" on:submit|preventDefault={handleAddCustomBang}>
                <input
                  type="text"
                  class="search short"
                  placeholder={L('@kisa', '@short')}
                  bind:value={newBangShortcut}
                />
                <input
                  type="text"
                  class="search short"
                  placeholder={L('Ad', 'Name')}
                  bind:value={newBangName}
                />
                <input
                  type="text"
                  class="search"
                  placeholder="https://site.com/search?q=%s"
                  bind:value={newBangTemplate}
                />
                <button type="submit" class="btn">{L('Ekle', 'Add')}</button>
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
                        {L('Kaldır', 'Remove')}
                      </button>
                    </li>
                  {/each}
                </ul>
              {/if}
            </div>
          </section>
          <section class="card" data-settings-ai-card>
            <h3>{L('Yapay Zekâ Asistanı ve Sayfa Özeti', 'AI Assistant & Page Summary')}</h3>
            <p class="muted">
              {L(
                'Sağ paneldeki yan sohbet (Sor) ve sağ tık Sayfa Özeti için ücretsiz Surf/Gemini ya da kendi OpenAI uyumlu sunucunu (Ollama, LM Studio, llama.cpp, vLLM, OpenRouter, OpenAI) bağlayabilirsin.',
                'Choose free Surf/Gemini or connect your own OpenAI-compatible server (Ollama, LM Studio, llama.cpp, vLLM, OpenRouter, OpenAI) for both side chat (Ask) and right-click Page Summary.'
              )}
            </p>

            <label class="row">
              <span class="row-text">
                <strong>{L('AI Sağlayıcısı', 'AI Provider')}</strong>
                <small>
                  {L(
                    'Yan sohbet ve sağ tık özetlerinde hangi arka ucun kullanılacağını seç.',
                    'Pick which backend powers side chat and right-click summaries.'
                  )}
                </small>
              </span>
              <select
                data-settings-ai-provider
                value={aiProvider}
                on:change={(e) => void setAiProviderMode(e.currentTarget.value as AiProviderMode)}
              >
                <option value="default">
                  {L('Surf Varsayılan / Google Gemini', 'Surf Default / Google Gemini')}
                </option>
                <option value="openai-compatible">
                  {L(
                    'OpenAI Uyumlu Sunucu (Ollama / LM Studio / Özel)',
                    'OpenAI-Compatible Server (Ollama / LM Studio / Custom)'
                  )}
                </option>
              </select>
            </label>

            <div class="openai-box" data-settings-openai-box>
              <strong>
                {L('OpenAI Uyumlu Sunucu Bağlantısı', 'OpenAI-Compatible Server Connection')}
              </strong>
              <small class="muted">
                {L(
                  'Yerel sunucular (http://localhost:11434/v1 gibi) için API anahtarı gerekmez. Uzak API anahtarları cihazında şifreli (safeStorage) saklanır.',
                  'Local servers (such as http://localhost:11434/v1) do not need an API key. Remote API keys are stored encrypted (safeStorage) on your device.'
                )}
              </small>

              <div class="bang-chips">
                {#each OPENAI_COMPATIBLE_PRESETS as preset (preset.id)}
                  <button
                    type="button"
                    class="preset-chip-btn"
                    on:click={() => applyOpenAIPreset(preset)}
                  >
                    {preset.label}
                  </button>
                {/each}
              </div>

              <div class="openai-fields">
                <label class="field-stack">
                  <span>{L('Sunucu Adresi (Base URL)', 'Server URL (Base URL)')}</span>
                  <input
                    type="text"
                    class="search"
                    spellcheck="false"
                    placeholder="http://localhost:11434/v1"
                    bind:value={openaiBaseUrl}
                  />
                </label>

                <label class="field-stack">
                  <span>{L('Model Adı', 'Model Name')}</span>
                  <div class="model-row">
                    <input
                      type="text"
                      class="search"
                      spellcheck="false"
                      placeholder="llama3.2 · qwen2.5:7b · gpt-4o-mini"
                      bind:value={openaiModel}
                    />
                    <button
                      type="button"
                      class="btn small"
                      disabled={openaiBusy}
                      on:click={() => void handleFetchOpenAIModels()}
                    >
                      {L('Modelleri Getir', 'Fetch Models')}
                    </button>
                  </div>
                </label>

                {#if openaiModels.length > 0}
                  <label class="field-stack">
                    <span>{L('Sunucudaki Modeller', 'Available Models')}</span>
                    <select
                      value={openaiModel}
                      on:change={(e) => (openaiModel = e.currentTarget.value)}
                    >
                      {#each openaiModels as m (m)}
                        <option value={m}>{m}</option>
                      {/each}
                    </select>
                  </label>
                {/if}

                <label class="field-stack">
                  <span>
                    {L('API Anahtarı (İsteğe bağlı)', 'API Key (Optional)')}
                    {#if openaiHasApiKey}
                      <em class="saved-tag">{L(' · Kayıtlı', ' · Saved')}</em>
                    {/if}
                  </span>
                  <input
                    type="password"
                    class="search"
                    autocomplete="off"
                    spellcheck="false"
                    placeholder={openaiHasApiKey
                      ? L('Değiştirmek için yeni anahtar gir…', 'Enter a new key to replace…')
                      : L(
                          'sk-... (yerel Ollama için boş bırak)',
                          'sk-... (leave blank for local Ollama)'
                        )}
                    bind:value={openaiApiKeyInput}
                  />
                </label>
              </div>

              <div class="privacy-actions">
                <button
                  type="button"
                  class="btn primary"
                  disabled={openaiBusy}
                  on:click={() => void handleSaveOpenAIConfig()}
                >
                  {openaiBusy ? L('Kaydediliyor…', 'Saving…') : L('Kaydet', 'Save')}
                </button>
                <button
                  type="button"
                  class="btn"
                  disabled={openaiBusy}
                  on:click={() => void handleTestOpenAIConnection()}
                >
                  {L('Bağlantıyı Test Et', 'Test Connection')}
                </button>
                {#if openaiHasApiKey}
                  <button
                    type="button"
                    class="btn"
                    disabled={openaiBusy}
                    on:click={() => void handleClearOpenAIKey()}
                  >
                    {L('Anahtarı Sil', 'Remove Key')}
                  </button>
                {/if}
              </div>

              {#if openaiErrorMsg}
                <p class="error-note">{openaiErrorMsg}</p>
              {:else if openaiStatusMsg}
                <p class="status-note">{openaiStatusMsg}</p>
              {/if}

              <div class="ai-profiles-block" data-settings-ai-profiles>
                <strong>
                  {L('Kayıtlı AI Profilleri (Hızlı Geçiş)', 'Saved AI Profiles (Quick Switcher)')}
                </strong>
                <small class="muted">
                  {L(
                    'Yerel Ollama, OpenRouter veya OpenAI gibi birden çok sunucuyu adlandırıp kaydet; sağ panelden veya Ctrl+K ile tek tıkla geç.',
                    'Save multiple endpoints (Local Ollama, OpenRouter, OpenAI, etc.) and switch in one click from the sidebar or Ctrl+K.'
                  )}
                </small>
                <div class="model-row">
                  <input
                    type="text"
                    class="search"
                    placeholder={L(
                      'Profil adı (ör. Yerel Ollama)',
                      'Profile name (e.g. Local Ollama)'
                    )}
                    bind:value={newAiProfileName}
                  />
                  <button
                    type="button"
                    class="btn small"
                    disabled={openaiBusy || !openaiBaseUrl.trim() || !openaiModel.trim()}
                    on:click={() => void handleSaveAsAiProfile()}
                  >
                    {L('Profil olarak kaydet', 'Save as profile')}
                  </button>
                </div>

                {#if aiProfilesList.length > 0}
                  <ul class="privacy-list">
                    {#each aiProfilesList as prof (prof.id)}
                      <li>
                        <div class="perm-info">
                          <strong>
                            {prof.name}
                            {#if prof.id === activeAiProfileId}
                              <em class="saved-tag">{L(' · Aktif', ' · Active')}</em>
                            {/if}
                          </strong>
                          <small>{prof.model} · {prof.baseUrl}</small>
                        </div>
                        <div class="preset-btn-row">
                          {#if prof.id !== activeAiProfileId}
                            <button
                              type="button"
                              class="btn small"
                              disabled={openaiBusy}
                              on:click={() => void handleActivateAiProfile(prof.id)}
                            >
                              {L('Seç', 'Use')}
                            </button>
                          {/if}
                          <button
                            type="button"
                            class="btn small"
                            disabled={openaiBusy}
                            on:click={() => void handleDeleteAiProfile(prof.id)}
                          >
                            {L('Sil', 'Delete')}
                          </button>
                        </div>
                      </li>
                    {/each}
                  </ul>
                {/if}
              </div>
            </div>

            <div class="gemini-divider">
              <strong>{L('Sayfa Özeti (Gemini AI)', 'Page Summary (Gemini AI)')}</strong>
              <p class="muted">
                {#if currentLang === 'en'}
                  Right-click any web page and choose <strong>Summarize Page (AI)</strong> or select
                  text and choose <strong>Summarize Selection (AI)</strong>. You can get a free
                  Gemini API key from Google AI Studio; the key is stored encrypted on your device.
                {:else}
                  Herhangi bir web sayfasında sağ tıklayıp <strong>Sayfayı Özetle (AI)</strong> veya
                  seçili metinde <strong>Seçimi Özetle (AI)</strong> diyebilirsin. Google AI Studio’dan
                  ücretsiz Gemini anahtarı alabilirsin; anahtar cihazında şifreli saklanır.
                {/if}
              </p>
              <div class="row">
                <span class="row-text">
                  <strong>{L('Durum', 'Status')}</strong>
                  <small>
                    {#if geminiConfigured}
                      {L(
                        `Gemini API anahtarı kayıtlı (${geminiModel})`,
                        `Gemini API key saved (${geminiModel})`
                      )}
                    {:else}
                      {L(
                        'Anahtar eklenmedi — yerel hızlı özet veya OpenAI uyumlu sunucu kullanılabilir',
                        'No key added — local quick summary or OpenAI-compatible server can be used'
                      )}
                    {/if}
                  </small>
                </span>
                <button
                  type="button"
                  class="btn small"
                  on:click={() => openExternal('https://aistudio.google.com/apikey')}
                >
                  {L('Ücretsiz Gemini anahtarı al ↗', 'Get a free Gemini key ↗')}
                </button>
              </div>
              <form class="allowlist-form" on:submit|preventDefault={handleSaveGeminiKey}>
                <input
                  type="password"
                  class="search"
                  autocomplete="off"
                  spellcheck="false"
                  placeholder={geminiConfigured
                    ? L(
                        'Yeni Gemini API anahtarıyla değiştir…',
                        'Replace with a new Gemini API key…'
                      )
                    : L(
                        'AIza… (Google AI Studio API anahtarı)',
                        'AIza… (Google AI Studio API key)'
                      )}
                  bind:value={geminiKeyInput}
                />
                <button type="submit" class="btn primary" disabled={geminiBusy}>
                  {geminiBusy ? L('Kaydediliyor…', 'Saving…') : L('Kaydet', 'Save')}
                </button>
                {#if geminiConfigured}
                  <button
                    type="button"
                    class="btn"
                    disabled={geminiBusy}
                    on:click={handleClearGeminiKey}
                  >
                    {L('Kaldır', 'Remove')}
                  </button>
                {/if}
              </form>
              {#if geminiErrorMsg}
                <p class="error-note">{geminiErrorMsg}</p>
              {:else if geminiStatusMsg}
                <p class="status-note">{geminiStatusMsg}</p>
              {/if}
            </div>
          </section>
          <section class="card" data-settings-vault-dotfiles-card>
            <h3>
              {L(
                'Yerel Markdown Kasası & Dotfiles Ayar Paketi',
                'Local Markdown Vault & Dotfiles Settings Bundle'
              )}
            </h3>

            <div class="row">
              <span class="row-text">
                <strong>
                  {L(
                    'Yerel Markdown Kasası (Obsidian / Logseq — Hesap gerekmez)',
                    'Local Markdown Vault (Obsidian / Logseq — No account needed)'
                  )}
                </strong>
                <small>
                  {localVaultFolder ||
                    L(
                      'Belgeler/Nitorel Surf/Marks · Ctrl+Shift+M kırpmaları ve vurgular buraya .md olarak yazılır.',
                      'Documents/Nitorel Surf/Marks · Ctrl+Shift+M clips and highlights save here as .md.'
                    )}
                </small>
              </span>
              <div class="preset-btn-row">
                <button
                  type="button"
                  class="btn small"
                  on:click={() => void handlePickLocalVaultFolder()}
                >
                  {L('Klasör seç', 'Pick folder')}
                </button>
                <button
                  type="button"
                  class="btn small"
                  on:click={() => void handleOpenLocalVaultFolder()}
                >
                  {L('Aç', 'Open')}
                </button>
                <button
                  type="button"
                  class="btn small"
                  disabled={exportingHighlights}
                  on:click={() => void handleExportHighlightsToVault()}
                >
                  {exportingHighlights
                    ? L('Aktarılıyor…', 'Exporting…')
                    : L('Vurguları aktar (.md)', 'Export highlights (.md)')}
                </button>
              </div>
            </div>
            {#if localVaultError}
              <p class="error-note">{localVaultError}</p>
            {:else if localVaultStatus}
              <p class="status-note">{localVaultStatus}</p>
            {/if}

            <div class="row">
              <span class="row-text">
                <strong>
                  {L('Tam Ayar Paketi (Dotfiles JSON)', 'Full Settings Bundle (Dotfiles JSON)')}
                </strong>
                <small>
                  {L(
                    'Tema, üst çubuk düzeni, özel arama motoru, bang’ler, AI profilleri ve kısayolları tek dosyaya aktar. Parolalar, çerezler ve API anahtarları asla dahil edilmez.',
                    'Export theme, toolbar layout, custom search, bangs, AI profiles, and shortcuts into one JSON file. Passwords, cookies, and API keys are never included.'
                  )}
                </small>
              </span>
              <div class="preset-btn-row">
                <button
                  type="button"
                  class="btn small"
                  data-settings-bundle-export
                  on:click={() => void handleExportSettingsBundle()}
                >
                  {L('Dışa aktar (.json)', 'Export (.json)')}
                </button>
                <button
                  type="button"
                  class="btn small"
                  data-settings-bundle-import
                  on:click={() => void handleImportSettingsBundle()}
                >
                  {L('İçe aktar (.json)', 'Import (.json)')}
                </button>
              </div>
            </div>
            {#if settingsBundleError}
              <p class="error-note">{settingsBundleError}</p>
            {:else if settingsBundleStatus}
              <p class="status-note">{settingsBundleStatus}</p>
            {/if}
          </section>
        {/if}

        <section class="card">
          <h3>{L('Hakkında', 'About')}</h3>
          <div class="about">
            <img src={appIcon} alt="" />
            <div>
              <strong>Nitorel Surf</strong>
              {#if version}<span class="version-pill">{version}</span>{/if}
              <small>
                {L(
                  "Okuyan, vurgulayan ve Nitorel'e gönderen PKM tarayıcısı.",
                  'The PKM browser that reads, highlights, and sends to Nitorel.'
                )}
              </small>
            </div>
          </div>

          {#if updateStatus?.available}
            <div class="update-banner" data-settings-update-banner>
              <div class="update-banner-head">
                <span class="rail-update-dot" aria-hidden="true"></span>
                <strong>
                  {L(
                    `Yeni sürüm hazır: ${updateStatus.latest}`,
                    `New version available: ${updateStatus.latest}`
                  )}
                </strong>
              </div>
              <p class="update-banner-hint">
                {#if updateStatus.channel === 'windows-installer'}
                  {L(
                    'Yeni Windows kurucusunu (.exe) GitHub Releases üzerinden indirip kurabilirsiniz.',
                    'You can download and install the new Windows installer (.exe) from GitHub Releases.'
                  )}
                {:else if updateStatus.channel === 'macos-dmg'}
                  {L(
                    'Yeni macOS paketini (.dmg) GitHub Releases üzerinden indirip kurabilirsiniz.',
                    'You can download and install the new macOS package (.dmg) from GitHub Releases.'
                  )}
                {:else if updateStatus.channel === 'pacman'}
                  {#if currentLang === 'en'}
                    To update on Arch / Omarchy, run <code>pacman -Syu</code> in your terminal.
                  {:else}
                    Arch / Omarchy üzerinde güncellemek için terminalde <code>pacman -Syu</code>
                    çalıştırabilirsiniz.
                  {/if}
                {:else}
                  {L(
                    'Güncelleme yönergeleri için indirme sayfasını açabilirsiniz.',
                    'Open the download page for update instructions.'
                  )}
                {/if}
              </p>
              {#if updateStatus.notes}
                <p class="update-banner-notes">
                  {L(updateStatus.notes, updateStatus.notesEn ?? updateStatus.notes)}
                </p>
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
                      ? L('Doğrulanıyor ve indiriliyor…', 'Verifying and downloading…')
                      : L(
                          'Windows kurucusunu indir ve doğrula (.exe)',
                          'Download and verify Windows installer (.exe)'
                        )}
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
                  {updateStatus.channel === 'windows-installer' ||
                  updateStatus.channel === 'macos-dmg'
                    ? L('Sürüm sayfasını aç', 'Open release page')
                    : L('Güncelleme yönergelerini aç', 'Open update instructions')}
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
              {L(
                `Güncel — en son sürümü kullanıyorsunuz (${updateStatus.current || version}).`,
                `Up to date — you are using the latest version (${updateStatus.current || version}).`
              )}
            </p>
          {/if}

          <div class="links">
            <button
              type="button"
              class="btn"
              disabled={checkingUpdate}
              on:click={() => void checkUpdates(true)}
            >
              {checkingUpdate
                ? L('Kontrol ediliyor…', 'Checking…')
                : L('Güncellemeleri kontrol et', 'Check for updates')}
            </button>
            <button class="btn" on:click={() => openExternal(SITE_URL)}>
              {L('Web sitesi', 'Website')}
            </button>
            <button class="btn" on:click={() => openExternal(REPO_URL)}>
              {L('Kaynak kodu', 'Source code')}
            </button>
          </div>

          <p class="support-note" data-settings-support>
            {#if currentLang === 'en'}
              Surf is free and ad-free. If you find it useful, you can
              <button type="button" class="link-btn" on:click={() => openExternal(SUPPORT_URL)}
                >support the project</button
              >.
            {:else}
              Surf ücretsiz ve reklamsız. İşine yarıyorsa
              <button type="button" class="link-btn" on:click={() => openExternal(SUPPORT_URL)}
                >projeyi destekleyebilirsin</button
              >.
            {/if}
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
              {L('Açık kaynak lisansları', 'Open-source licenses')}
              {#if licenses}<span class="count">{licenses.length}</span>{/if}
            </button>

            {#if showLicenses}
              <div class="licenses">
                {#if licenseState === 'loading'}
                  <p class="muted">{L('Lisanslar yükleniyor…', 'Loading licenses…')}</p>
                {:else if licenseState === 'failed'}
                  <p class="muted">
                    {L(
                      'Lisans listesi bu derlemede bulunamadı. Kaynak koddaki lisans dosyalarına bakabilirsin.',
                      'The license list was not found in this build. You can check the license files in the source code.'
                    )}
                  </p>
                {:else if licenses}
                  <input
                    class="search"
                    type="search"
                    placeholder={L('Paket ya da lisans ara', 'Search package or license')}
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
                      <li class="muted">{L('Eşleşen paket yok.', 'No matching packages.')}</li>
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

  .theme-picker-block {
    display: grid;
    gap: 10px;
    padding: 12px 0;
    border-top: 1px solid var(--line);
  }

  .theme-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(175px, 1fr));
    gap: 8px;
  }

  .theme-card {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 9px 10px;
    border-radius: 11px;
    border: 1.5px solid var(--line);
    background: var(--nt-paper, transparent);
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition:
      border-color 120ms ease,
      transform 120ms ease;

    &:hover {
      border-color: var(--accent);
      transform: translateY(-1px);
    }

    &.active {
      border-color: var(--accent);
      box-shadow: 0 0 0 1px var(--accent);
    }
  }

  .theme-swatch {
    width: 24px;
    height: 24px;
    border-radius: 999px;
    border: 1.5px solid;
    display: grid;
    place-items: center;
    flex-shrink: 0;

    span {
      width: 10px;
      height: 10px;
      border-radius: 999px;
    }
  }

  .theme-meta {
    display: grid;
    gap: 1px;
    min-width: 0;

    strong {
      font-size: 0.84rem;
      font-weight: 650;
    }

    small {
      font-size: 0.72rem;
      color: var(--sub);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }

  .preset-btn-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .toolbar-toggle-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 4px 16px;
  }

  .row.compact {
    padding: 8px 0;
  }

  .custom-search-box,
  .openai-box,
  .gemini-divider {
    display: grid;
    gap: 10px;
    padding-top: 12px;
    border-top: 1px solid var(--line);
  }

  .custom-search-form {
    display: grid;
    grid-template-columns: 140px 1fr auto;
    gap: 8px;
  }

  .preset-chip-btn {
    font: inherit;
    font-size: 0.74rem;
    font-weight: 600;
    padding: 4px 9px;
    border-radius: 999px;
    border: 1px solid var(--line);
    background: transparent;
    color: inherit;
    cursor: pointer;

    &:hover {
      border-color: var(--accent);
    }
  }

  .openai-fields {
    display: grid;
    gap: 10px;
  }

  .field-stack {
    display: grid;
    gap: 5px;

    > span {
      font-size: 0.8rem;
      font-weight: 650;
      color: var(--sub);
    }
  }

  .model-row {
    display: flex;
    gap: 8px;

    input {
      flex: 1;
      min-width: 0;
    }
  }

  .saved-tag {
    font-style: normal;
    color: #16a34a;
  }

  .accent-controls {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .accent-dot {
    width: 20px;
    height: 20px;
    border-radius: 999px;
    border: 2px solid transparent;
    padding: 0;
    cursor: pointer;

    &.active {
      border-color: var(--text);
      transform: scale(1.1);
    }
  }

  .accent-color-input {
    width: 28px;
    height: 24px;
    padding: 0;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: transparent;
    cursor: pointer;
  }

  .ai-profiles-block {
    display: grid;
    gap: 8px;
    margin-top: 12px;
    padding-top: 12px;
    border-top: 1px dashed var(--line);
  }

  @media (max-width: 680px) {
    .toolbar-toggle-grid,
    .custom-search-form {
      grid-template-columns: 1fr;
    }
  }
</style>
