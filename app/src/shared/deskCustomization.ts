import type { BookmarksBarMode, DeskCustomShortcut, DeskCustomizationSettings } from '@deta/types'
import { pickLang } from './lang.mjs'

export type NormalizedDeskCustomization = {
  show_greeting: boolean
  show_nitorel_apps: boolean
  visible_nitorel_apps: {
    dump: boolean
    marks: boolean
    day: boolean
  }
  show_capture: boolean
  show_bookmarks: boolean
  show_media: boolean
  bookmarks_bar_mode: BookmarksBarMode
  toolbar_reader_mode: boolean
  toolbar_screenshot: boolean
  toolbar_password_vault: boolean
  toolbar_bookmarks_save: boolean
  toolbar_extensions: boolean
  toolbar_nito: boolean
  toolbar_github: boolean
  toolbar_feedcrumb: boolean
  toolbar_marks_writings: boolean
  toolbar_agenda: boolean
  custom_shortcuts: DeskCustomShortcut[]
}

export function normalizeBookmarksBarMode(value: unknown): BookmarksBarMode {
  if (value === 'always' || value === 'off' || value === 'horizontal') return value
  return 'horizontal'
}

export function shouldShowBookmarksBar(
  mode: BookmarksBarMode | undefined,
  orientation: 'horizontal' | 'vertical',
  zenMode = false
): boolean {
  if (zenMode) return false
  const normalized = normalizeBookmarksBarMode(mode)
  if (normalized === 'always') return true
  if (normalized === 'off') return false
  return orientation === 'horizontal'
}

export const MAX_CUSTOM_SHORTCUTS = 12

export const DEFAULT_DESK_CUSTOMIZATION: NormalizedDeskCustomization = {
  show_greeting: true,
  show_nitorel_apps: true,
  visible_nitorel_apps: {
    dump: true,
    marks: true,
    day: true
  },
  show_capture: true,
  show_bookmarks: true,
  show_media: true,
  bookmarks_bar_mode: 'horizontal',
  toolbar_reader_mode: false,
  toolbar_screenshot: false,
  toolbar_password_vault: true,
  toolbar_bookmarks_save: true,
  toolbar_extensions: true,
  toolbar_nito: true,
  toolbar_github: true,
  toolbar_feedcrumb: true,
  toolbar_marks_writings: true,
  toolbar_agenda: true,
  custom_shortcuts: []
}

export function sanitizeCustomShortcutUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 1000) return null
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  try {
    const parsed = new URL(withScheme)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    if (parsed.username || parsed.password) return null
    if (!parsed.hostname || !parsed.hostname.includes('.')) return null
    return parsed.href
  } catch {
    return null
  }
}

export function sanitizeCustomShortcuts(raw: unknown): DeskCustomShortcut[] {
  if (!Array.isArray(raw)) return []
  const seenIds = new Set<string>()
  const out: DeskCustomShortcut[] = []

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const url = sanitizeCustomShortcutUrl(rec.url)
    if (!url) continue
    const rawName = typeof rec.name === 'string' ? rec.name.trim().slice(0, 32) : ''
    let fallbackName = pickLang('Kısayol', 'Shortcut')
    try {
      fallbackName =
        new URL(url).hostname.replace(/^www\./, '').slice(0, 32) || pickLang('Kısayol', 'Shortcut')
    } catch {
      fallbackName = pickLang('Kısayol', 'Shortcut')
    }
    const name = rawName || fallbackName
    const rawId = typeof rec.id === 'string' ? rec.id.trim().slice(0, 48) : ''
    const id =
      rawId && !seenIds.has(rawId)
        ? rawId
        : `sc-${out.length + 1}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '')}`
    if (seenIds.has(id)) continue
    seenIds.add(id)
    const target: 'sidebar' | 'tab' = rec.target === 'tab' ? 'tab' : 'sidebar'
    out.push({ id, name, url, target })
    if (out.length >= MAX_CUSTOM_SHORTCUTS) break
  }

  return out
}

export function normalizeDeskCustomization(
  raw: DeskCustomizationSettings | null | undefined
): NormalizedDeskCustomization {
  const src = raw && typeof raw === 'object' ? raw : {}
  const apps =
    src.visible_nitorel_apps && typeof src.visible_nitorel_apps === 'object'
      ? src.visible_nitorel_apps
      : {}
  return {
    show_greeting: src.show_greeting !== false,
    show_nitorel_apps: src.show_nitorel_apps !== false,
    visible_nitorel_apps: {
      dump: apps.dump !== false,
      marks: apps.marks !== false,
      day: apps.day !== false
    },
    show_capture: src.show_capture !== false,
    show_bookmarks: src.show_bookmarks !== false,
    show_media: src.show_media !== false,
    bookmarks_bar_mode: normalizeBookmarksBarMode(src.bookmarks_bar_mode),
    toolbar_reader_mode: src.toolbar_reader_mode === true,
    toolbar_screenshot: src.toolbar_screenshot === true,
    toolbar_password_vault: src.toolbar_password_vault !== false,
    toolbar_bookmarks_save: src.toolbar_bookmarks_save !== false,
    toolbar_extensions: src.toolbar_extensions !== false,
    toolbar_nito: src.toolbar_nito !== false,
    toolbar_github: src.toolbar_github !== false,
    toolbar_feedcrumb: src.toolbar_feedcrumb !== false,
    toolbar_marks_writings: src.toolbar_marks_writings !== false,
    toolbar_agenda: src.toolbar_agenda !== false,
    custom_shortcuts: sanitizeCustomShortcuts(src.custom_shortcuts)
  }
}

export function applyMinimalToolbarPreset(
  current: NormalizedDeskCustomization
): NormalizedDeskCustomization {
  return {
    ...current,
    toolbar_reader_mode: false,
    toolbar_screenshot: false,
    toolbar_password_vault: false,
    toolbar_bookmarks_save: true,
    toolbar_extensions: false,
    toolbar_nito: true,
    toolbar_github: false,
    toolbar_feedcrumb: false,
    toolbar_marks_writings: false,
    toolbar_agenda: false
  }
}

export function applyFullToolbarPreset(
  current: NormalizedDeskCustomization
): NormalizedDeskCustomization {
  return {
    ...current,
    toolbar_reader_mode: true,
    toolbar_screenshot: true,
    toolbar_password_vault: true,
    toolbar_bookmarks_save: true,
    toolbar_extensions: true,
    toolbar_nito: true,
    toolbar_github: true,
    toolbar_feedcrumb: true,
    toolbar_marks_writings: true,
    toolbar_agenda: true
  }
}

export function addCustomShortcut(
  current: NormalizedDeskCustomization,
  input: { name: string; url: string; target?: 'sidebar' | 'tab' }
): { ok: true; next: NormalizedDeskCustomization } | { ok: false; error: string } {
  if (current.custom_shortcuts.length >= MAX_CUSTOM_SHORTCUTS) {
    return {
      ok: false,
      error: pickLang(
        `En fazla ${MAX_CUSTOM_SHORTCUTS} özel kısayol eklenebilir.`,
        `You can add up to ${MAX_CUSTOM_SHORTCUTS} custom shortcuts.`
      )
    }
  }
  const url = sanitizeCustomShortcutUrl(input.url)
  if (!url) {
    return {
      ok: false,
      error: pickLang(
        'Geçerli bir web adresi girin (ör. linear.app veya https://...).',
        'Enter a valid web address (e.g., linear.app or https://...).'
      )
    }
  }
  const hostname = new URL(url).hostname.replace(/^www\./, '')
  const name = (input.name || '').trim().slice(0, 32) || hostname.slice(0, 32)
  const target: 'sidebar' | 'tab' = input.target === 'tab' ? 'tab' : 'sidebar'
  const id = `sc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  return {
    ok: true,
    next: {
      ...current,
      custom_shortcuts: [...current.custom_shortcuts, { id, name, url, target }]
    }
  }
}

export function removeCustomShortcut(
  current: NormalizedDeskCustomization,
  id: string
): NormalizedDeskCustomization {
  return {
    ...current,
    custom_shortcuts: current.custom_shortcuts.filter((s) => s.id !== id)
  }
}

export function resetDeskCustomization(): NormalizedDeskCustomization {
  return {
    ...DEFAULT_DESK_CUSTOMIZATION,
    visible_nitorel_apps: { ...DEFAULT_DESK_CUSTOMIZATION.visible_nitorel_apps },
    custom_shortcuts: []
  }
}
