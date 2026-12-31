export type AppLanguage = 'tr' | 'en'

export const SUPPORTED_APP_LANGUAGES: readonly AppLanguage[] = ['tr', 'en'] as const
export const DEFAULT_APP_LANGUAGE: AppLanguage = 'tr'

export const I18N_TR = {
  'common.cancel': 'İptal',
  'common.close': 'Kapat',
  'common.save': 'Kaydet',
  'common.continue': 'Devam et',
  'common.delete': 'Sil',
  'common.remove': 'Kaldır',
  'common.add': 'Ekle',
  'common.edit': 'Düzenle',
  'common.copy': 'Kopyala',
  'common.copied': 'Kopyalandı',
  'common.refresh': 'Yenile',
  'common.open': 'Aç',
  'common.search': 'Ara',
  'common.reset': 'Sıfırla',
  'common.done': 'Tamam',
  'common.loading': 'Yükleniyor…',
  'common.retry': 'Yeniden dene',
  'common.enable': 'Etkinleştir',
  'common.disable': 'Devre dışı bırak',
  'common.on': 'Açık',
  'common.off': 'Kapalı',
  'language.name.tr': 'Türkçe',
  'language.name.en': 'English',
  'language.setup.eyebrow': 'Nitorel Surf · İlk Kurulum',
  'language.setup.title': 'Uygulama dilini seç',
  'language.setup.subtitle':
    'Menüler, ayarlar ve arayüz seçtiğin dilde açılır. Dilediğin zaman Ayarlar → Genel altından değiştirebilirsin.',
  'language.setup.trDesc': 'Tüm arayüz, menüler ve ayarlar Türkçe olarak gösterilir.',
  'language.setup.enDesc': 'Show all menus, settings, and interface text in English.',
  'language.setup.detected': 'Sistem dili',
  'language.setup.confirm': 'Türkçe ile devam et',
  'settings.language.title': 'Uygulama Dili',
  'settings.language.desc':
    'Arayüz, menüler ve ayarlar anında seçtiğin dile geçer. Yeni kurulumlarda başlangıçta sorulur.',
  'settings.language.label': 'Arayüz dili',
  'settings.language.saved': 'Dil güncellendi: {language}'
} as const

export type I18nKey = keyof typeof I18N_TR

export const I18N_EN: Record<I18nKey, string> = {
  'common.cancel': 'Cancel',
  'common.close': 'Close',
  'common.save': 'Save',
  'common.continue': 'Continue',
  'common.delete': 'Delete',
  'common.remove': 'Remove',
  'common.add': 'Add',
  'common.edit': 'Edit',
  'common.copy': 'Copy',
  'common.copied': 'Copied',
  'common.refresh': 'Refresh',
  'common.open': 'Open',
  'common.search': 'Search',
  'common.reset': 'Reset',
  'common.done': 'Done',
  'common.loading': 'Loading…',
  'common.retry': 'Retry',
  'common.enable': 'Enable',
  'common.disable': 'Disable',
  'common.on': 'On',
  'common.off': 'Off',
  'language.name.tr': 'Türkçe',
  'language.name.en': 'English',
  'language.setup.eyebrow': 'Nitorel Surf · First-Time Setup',
  'language.setup.title': 'Choose your language',
  'language.setup.subtitle':
    'Menus, settings, and interface text will use your chosen language. You can change it anytime in Settings → General.',
  'language.setup.trDesc': 'Tüm arayüz, menüler ve ayarlar Türkçe olarak gösterilir.',
  'language.setup.enDesc': 'Show all menus, settings, and interface text in English.',
  'language.setup.detected': 'System language',
  'language.setup.confirm': 'Continue in English',
  'settings.language.title': 'App Language',
  'settings.language.desc':
    'Interface text, menus, and settings switch immediately. Fresh installs prompt for language on first launch.',
  'settings.language.label': 'Interface language',
  'settings.language.saved': 'Language updated: {language}'
}

export const I18N_MESSAGES: Record<AppLanguage, Record<I18nKey, string>> = {
  tr: I18N_TR,
  en: I18N_EN
}

export function normalizeAppLanguage(
  value: unknown,
  fallback: AppLanguage = DEFAULT_APP_LANGUAGE
): AppLanguage {
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase()
    if (lower === 'en' || lower.startsWith('en-') || lower.startsWith('en_')) return 'en'
    if (lower === 'tr' || lower.startsWith('tr-') || lower.startsWith('tr_')) return 'tr'
  }
  return fallback
}

export function detectSystemLanguage(locale?: string | null): AppLanguage {
  const candidate =
    locale ??
    (typeof navigator !== 'undefined' ? navigator.language : undefined) ??
    (typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().locale : undefined)
  if (typeof candidate === 'string' && candidate.trim()) {
    return candidate.trim().toLowerCase().startsWith('tr') ? 'tr' : 'en'
  }
  return DEFAULT_APP_LANGUAGE
}

let currentLanguage: AppLanguage = DEFAULT_APP_LANGUAGE
const listeners = new Set<(lang: AppLanguage) => void>()

function applyDocumentLanguage(lang: AppLanguage): void {
  ;(globalThis as Record<string, unknown>).__NITOREL_APP_LANG__ = lang
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = lang
    document.documentElement.dataset.appLang = lang
  }
}

export function getAppLanguage(): AppLanguage {
  return currentLanguage
}

export function setAppLanguage(lang: unknown): AppLanguage {
  const next = normalizeAppLanguage(lang, currentLanguage)
  const changed = next !== currentLanguage
  currentLanguage = next
  applyDocumentLanguage(next)
  if (changed) {
    for (const listener of listeners) {
      try {
        listener(next)
      } catch {
        // Ignore subscriber errors so all listeners still receive updates
      }
    }
  }
  return next
}

export function subscribeAppLanguage(listener: (lang: AppLanguage) => void): () => void {
  listeners.add(listener)
  listener(currentLanguage)
  return () => {
    listeners.delete(listener)
  }
}

export const appLanguage = {
  subscribe: subscribeAppLanguage,
  get: getAppLanguage,
  set: (lang: AppLanguage): void => {
    setAppLanguage(lang)
  }
}

export function formatTemplate(template: string, params?: Record<string, string | number>): string {
  if (!params) return template
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key: string) => {
    const val = params[key]
    return val === undefined || val === null ? match : String(val)
  })
}

export function t(
  key: I18nKey,
  params?: Record<string, string | number>,
  lang: AppLanguage = currentLanguage
): string {
  const table = I18N_MESSAGES[lang] ?? I18N_MESSAGES[DEFAULT_APP_LANGUAGE]
  const raw = table[key] ?? I18N_MESSAGES[DEFAULT_APP_LANGUAGE][key] ?? key
  return formatTemplate(raw, params)
}

export function pickLang(tr: string, en: string, lang: AppLanguage = currentLanguage): string {
  return lang === 'en' ? en : tr
}

export function isEnglish(lang: AppLanguage = currentLanguage): boolean {
  return lang === 'en'
}

type RendererApiLike = {
  getUserConfig?: () =>
    | { settings?: { app_language?: unknown } }
    | Promise<{ settings?: { app_language?: unknown } }>
  onUserConfigSettingsChange?: (
    cb: (settings: { app_language?: unknown }) => void
  ) => (() => void) | void
}

let rendererLanguageInitialized = false

export function initRendererAppLanguage(api?: RendererApiLike | null): void {
  const target =
    api ??
    (typeof window !== 'undefined'
      ? (window as unknown as { api?: RendererApiLike }).api
      : undefined)

  if (!target) {
    applyDocumentLanguage(currentLanguage)
    return
  }

  const applyFromConfig = (cfg: { settings?: { app_language?: unknown } } | null | undefined) => {
    if (cfg?.settings?.app_language !== undefined) {
      setAppLanguage(cfg.settings.app_language)
    } else {
      applyDocumentLanguage(currentLanguage)
    }
  }

  try {
    const maybe = target.getUserConfig?.()
    if (maybe && typeof (maybe as Promise<unknown>).then === 'function') {
      void (maybe as Promise<{ settings?: { app_language?: unknown } }>)
        .then(applyFromConfig)
        .catch(() => applyDocumentLanguage(currentLanguage))
    } else {
      applyFromConfig(maybe as { settings?: { app_language?: unknown } } | undefined)
    }
  } catch {
    applyDocumentLanguage(currentLanguage)
  }

  if (!rendererLanguageInitialized && typeof target.onUserConfigSettingsChange === 'function') {
    rendererLanguageInitialized = true
    try {
      target.onUserConfigSettingsChange((settings) => {
        if (settings?.app_language !== undefined) {
          setAppLanguage(settings.app_language)
        }
      })
    } catch {
      // Ignore if listener registration is unavailable in isolated contexts
    }
  }
}
