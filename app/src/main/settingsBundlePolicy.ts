/**
 * Pure serializer & sanitizer for Nitorel Surf dotfiles-friendly settings bundles.
 * Never exports or imports passwords, cookies, OAuth tokens, sync tokens, or API keys.
 * Zero Electron imports so it can be unit-tested directly with `node --test`.
 */

export const SETTINGS_BUNDLE_SCHEMA = 'nitorel-surf-settings-v1'

const ALLOWED_THEMES = new Set(['paper', 'snow', 'sepia', 'forest', 'ocean', 'nord', 'midnight'])
const ALLOWED_FONTS = new Set(['default', 'serif', 'sans', 'mono'])
const ALLOWED_READER_SCALES = new Set([0.9, 1, 1.1, 1.25])
const ALLOWED_AI_PROVIDERS = new Set(['default', 'gemini', 'openai-compatible'])
const ALLOWED_LANGS = new Set(['tr', 'en'])
const ALLOWED_ORIENTATIONS = new Set(['vertical', 'horizontal'])
const ALLOWED_BOOKMARKS_MODES = new Set(['horizontal', 'always', 'off'])
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i

export interface ExportedAiProfile {
  id: string
  name: string
  baseUrl: string
  model: string
}

export interface SettingsBundleV1 {
  schema: typeof SETTINGS_BUNDLE_SCHEMA
  exportedAt: string
  settings: Record<string, unknown>
}

function sanitizeSafeUrl(raw: unknown, allowLocalHttp: boolean): string {
  if (typeof raw !== 'string') return ''
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 500) return ''
  try {
    const u = new URL(trimmed)
    if (u.username || u.password) return ''
    if (u.protocol === 'https:') return trimmed
    if (allowLocalHttp && u.protocol === 'http:') return trimmed
    return ''
  } catch {
    return ''
  }
}

function sanitizeStringArray(raw: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const clean = item.trim().toLowerCase().slice(0, maxLen)
    if (!clean || seen.has(clean)) continue
    seen.add(clean)
    out.push(clean)
    if (out.length >= maxItems) break
  }
  return out
}

function sanitizeBangs(raw: unknown): Array<{ shortcut: string; name: string; template: string }> {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: Array<{ shortcut: string; name: string; template: string }> = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const shortcut =
      typeof rec.shortcut === 'string'
        ? rec.shortcut
            .trim()
            .toLowerCase()
            .replace(/^[@!]+/, '')
        : ''
    const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 48) : ''
    const template = typeof rec.template === 'string' ? rec.template.trim() : ''
    if (!shortcut || !/^[a-z0-9_-]{1,20}$/.test(shortcut) || seen.has(shortcut)) continue
    if (!/^https?:\/\//i.test(template) || !template.includes('%s')) continue
    seen.add(shortcut)
    out.push({ shortcut, name: name || shortcut.toUpperCase(), template })
    if (out.length >= 40) break
  }
  return out
}

function sanitizeAiProfiles(raw: unknown): ExportedAiProfile[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: ExportedAiProfile[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const id = typeof rec.id === 'string' ? rec.id.trim().slice(0, 64) : ''
    const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 64) : ''
    const baseUrl = sanitizeSafeUrl(rec.baseUrl, true)
    const model = typeof rec.model === 'string' ? rec.model.trim().slice(0, 160) : ''
    if (!id || !/^[a-z0-9_-]+$/i.test(id) || seen.has(id)) continue
    if (!baseUrl || !model) continue
    seen.add(id)
    // Explicitly omit apiKey / secret fields even if present in user input
    out.push({ id, name: name || model, baseUrl, model })
    if (out.length >= 12) break
  }
  return out
}

function sanitizeDeskCustomization(raw: unknown): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const src = raw as Record<string, unknown>
  const out: Record<string, unknown> = {}
  const boolKeys = [
    'show_greeting',
    'show_nitorel_apps',
    'show_capture',
    'show_bookmarks',
    'show_media',
    'toolbar_reader_mode',
    'toolbar_screenshot',
    'toolbar_password_vault',
    'toolbar_bookmarks_save',
    'toolbar_extensions',
    'toolbar_nito',
    'toolbar_github',
    'toolbar_feedcrumb',
    'toolbar_marks_writings',
    'toolbar_agenda'
  ]
  for (const key of boolKeys) {
    if (typeof src[key] === 'boolean') out[key] = src[key]
  }
  if (
    typeof src.bookmarks_bar_mode === 'string' &&
    ALLOWED_BOOKMARKS_MODES.has(src.bookmarks_bar_mode)
  ) {
    out.bookmarks_bar_mode = src.bookmarks_bar_mode
  }
  if (src.visible_nitorel_apps && typeof src.visible_nitorel_apps === 'object') {
    const apps = src.visible_nitorel_apps as Record<string, unknown>
    out.visible_nitorel_apps = {
      dump: apps.dump !== false,
      marks: apps.marks !== false,
      day: apps.day !== false
    }
  }
  if (Array.isArray(src.custom_shortcuts)) {
    const list: Array<{ id: string; name: string; url: string; target: 'sidebar' | 'tab' }> = []
    for (const item of src.custom_shortcuts) {
      if (!item || typeof item !== 'object') continue
      const r = item as Record<string, unknown>
      const url = sanitizeSafeUrl(r.url, true)
      const name = typeof r.name === 'string' ? r.name.trim().slice(0, 48) : ''
      if (!url || !name) continue
      const id =
        typeof r.id === 'string' && r.id.trim() ? r.id.trim().slice(0, 48) : `sc-${list.length + 1}`
      list.push({
        id,
        name,
        url,
        target: r.target === 'sidebar' ? 'sidebar' : 'tab'
      })
      if (list.length >= 16) break
    }
    out.custom_shortcuts = list
  }
  return out
}

function sanitizeShortcutOverrides(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const out: Record<string, string> = {}
  let count = 0
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v !== 'string') continue
    const key = k.trim().slice(0, 64)
    const val = v.trim().slice(0, 64)
    if (!key || !val) continue
    out[key] = val
    count++
    if (count >= 80) break
  }
  return out
}

/**
 * Extracts a safe, portable, dotfiles-friendly settings snapshot from `UserSettings`.
 * Strictly allowlisted so tokens, passwords, cookies, and API keys can never leak.
 */
export function buildSettingsBundle(
  settings: Record<string, unknown>,
  nowIso = new Date().toISOString()
): SettingsBundleV1 {
  const safe = sanitizeSettingsBundlePatch(settings)
  return {
    schema: SETTINGS_BUNDLE_SCHEMA,
    exportedAt: nowIso,
    settings: safe
  }
}

/**
 * Validates and sanitizes an imported settings object into a safe `UserSettings` patch.
 */
export function sanitizeSettingsBundlePatch(
  source: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {}

  if (typeof source.app_language === 'string' && ALLOWED_LANGS.has(source.app_language)) {
    out.app_language = source.app_language
  }
  if (source.app_style === 'light' || source.app_style === 'dark') {
    out.app_style = source.app_style
  }
  if (typeof source.app_theme === 'string' && ALLOWED_THEMES.has(source.app_theme)) {
    out.app_theme = source.app_theme
  }
  if (typeof source.app_accent_color === 'string') {
    const c = source.app_accent_color.trim().toLowerCase()
    if (c === '' || HEX_COLOR_RE.test(c)) out.app_accent_color = c
  }
  if (typeof source.app_font_preset === 'string' && ALLOWED_FONTS.has(source.app_font_preset)) {
    out.app_font_preset = source.app_font_preset
  }
  if (
    typeof source.reader_font_scale === 'number' &&
    ALLOWED_READER_SCALES.has(source.reader_font_scale)
  ) {
    out.reader_font_scale = source.reader_font_scale
  }
  if (
    typeof source.tabs_orientation === 'string' &&
    ALLOWED_ORIENTATIONS.has(source.tabs_orientation)
  ) {
    out.tabs_orientation = source.tabs_orientation
  }

  const desk = sanitizeDeskCustomization(source.desk_customization)
  if (desk) out.desk_customization = desk

  if (typeof source.search_engine === 'string' && source.search_engine.trim()) {
    out.search_engine = source.search_engine.trim().slice(0, 48)
  }
  if (typeof source.custom_search_name === 'string') {
    out.custom_search_name = source.custom_search_name.trim().slice(0, 64)
  }
  if (typeof source.custom_search_url === 'string') {
    const trimmed = source.custom_search_url.trim()
    if (!trimmed) {
      out.custom_search_url = ''
    } else if (trimmed.includes('%s') && sanitizeSafeUrl(trimmed.replace(/%s/g, 'q'), true)) {
      out.custom_search_url = trimmed.slice(0, 500)
    }
  }
  if (Array.isArray(source.custom_search_bangs)) {
    out.custom_search_bangs = sanitizeBangs(source.custom_search_bangs)
  }
  if (typeof source.search_suggestions === 'boolean') {
    out.search_suggestions = source.search_suggestions
  }

  if (typeof source.ai_provider === 'string' && ALLOWED_AI_PROVIDERS.has(source.ai_provider)) {
    out.ai_provider = source.ai_provider
  }
  if (typeof source.ai_openai_base_url === 'string') {
    const trimmed = source.ai_openai_base_url.trim()
    out.ai_openai_base_url = trimmed ? sanitizeSafeUrl(trimmed, true) : ''
  }
  if (typeof source.ai_openai_model === 'string') {
    out.ai_openai_model = source.ai_openai_model.trim().slice(0, 160)
  }
  if (Array.isArray(source.ai_profiles)) {
    out.ai_profiles = sanitizeAiProfiles(source.ai_profiles)
  }
  if (typeof source.ai_active_profile_id === 'string') {
    out.ai_active_profile_id = source.ai_active_profile_id.trim().slice(0, 64)
  }

  const shortcuts = sanitizeShortcutOverrides(source.shortcut_overrides)
  if (shortcuts) out.shortcut_overrides = shortcuts

  const boolFields = [
    'memory_saver',
    'adblockerEnabled',
    'https_only_mode',
    'https_upgrade',
    'phishing_protection',
    'strip_tracking_params',
    'spellcheck_enabled',
    'auto_toggle_pip',
    'open_links_in_glance',
    'historySwipeGesture',
    'force_dark_enabled'
  ]
  for (const field of boolFields) {
    if (typeof source[field] === 'boolean') out[field] = source[field]
  }

  if (
    typeof source.tab_sleep_minutes === 'number' &&
    [15, 30, 60].includes(source.tab_sleep_minutes)
  ) {
    out.tab_sleep_minutes = source.tab_sleep_minutes
  }
  if (Array.isArray(source.tab_sleep_allowlist)) {
    out.tab_sleep_allowlist = sanitizeStringArray(source.tab_sleep_allowlist, 100, 160)
  }
  if (Array.isArray(source.adblock_allowlist)) {
    out.adblock_allowlist = sanitizeStringArray(source.adblock_allowlist, 200, 160)
  }

  return out
}

export function parseSettingsBundle(
  rawJson: string
): { ok: true; patch: Record<string, unknown>; count: number } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'invalid_json_object' }
    }
    if (parsed.schema !== SETTINGS_BUNDLE_SCHEMA) {
      return { ok: false, error: 'unsupported_schema' }
    }
    if (!parsed.settings || typeof parsed.settings !== 'object' || Array.isArray(parsed.settings)) {
      return { ok: false, error: 'missing_settings' }
    }
    const patch = sanitizeSettingsBundlePatch(parsed.settings as Record<string, unknown>)
    const count = Object.keys(patch).length
    if (count === 0) {
      return { ok: false, error: 'empty_settings' }
    }
    return { ok: true, patch, count }
  } catch {
    return { ok: false, error: 'parse_error' }
  }
}
