import type { AppFontPreset, AppThemeId } from '@deta/types'

export type ThemePresetMeta = {
  id: AppThemeId
  labelTr: string
  labelEn: string
  descTr: string
  descEn: string
  lightPreview: { bg: string; surface: string; accent: string; ink: string }
  darkPreview: { bg: string; surface: string; accent: string; ink: string }
}

export type FontPresetMeta = {
  id: AppFontPreset
  labelTr: string
  labelEn: string
  sampleTr: string
  sampleEn: string
}

export const APP_THEME_PRESETS: readonly ThemePresetMeta[] = [
  {
    id: 'paper',
    labelTr: 'Kâğıt (Nitorel)',
    labelEn: 'Paper (Nitorel)',
    descTr: 'Sıcak krem kâğıt, mürekkep ve şeftali',
    descEn: 'Warm cream paper, ink, and peach',
    lightPreview: { bg: '#fbf6ec', surface: '#efe4cf', accent: '#c9853e', ink: '#1b1712' },
    darkPreview: { bg: '#1c1915', surface: '#24201a', accent: '#f2c48d', ink: '#efe4cf' }
  },
  {
    id: 'snow',
    labelTr: 'Kar (Sade)',
    labelEn: 'Snow (Minimal)',
    descTr: 'Temiz, yüksek kontrastlı nötr görünüm',
    descEn: 'Clean, high-contrast neutral surface',
    lightPreview: { bg: '#fafafa', surface: '#f0f1f4', accent: '#2563eb', ink: '#14161a' },
    darkPreview: { bg: '#111214', surface: '#1a1c20', accent: '#60a5fa', ink: '#eceff4' }
  },
  {
    id: 'sepia',
    labelTr: 'Sepya',
    labelEn: 'Sepia',
    descTr: 'Uzun okumalar için yumuşak parşömen tonları',
    descEn: 'Soft parchment tones for long reading',
    lightPreview: { bg: '#f4ecd8', surface: '#e8dcc2', accent: '#a16207', ink: '#2c2218' },
    darkPreview: { bg: '#201b16', surface: '#2b241d', accent: '#eab308', ink: '#f0e6d2' }
  },
  {
    id: 'forest',
    labelTr: 'Orman',
    labelEn: 'Forest',
    descTr: 'Sakin adaçayı ve çam yeşili paleti',
    descEn: 'Calm sage and pine green palette',
    lightPreview: { bg: '#f1f5f0', surface: '#e2ece1', accent: '#2f7d57', ink: '#16231b' },
    darkPreview: { bg: '#121a15', surface: '#1a251e', accent: '#6ee7b7', ink: '#e3efe6' }
  },
  {
    id: 'ocean',
    labelTr: 'Okyanus',
    labelEn: 'Ocean',
    descTr: 'Serin kaya grisi ve deniz mavisi',
    descEn: 'Cool slate and deep sea blue',
    lightPreview: { bg: '#f0f5f9', surface: '#e1ebf3', accent: '#0284c7', ink: '#12202d' },
    darkPreview: { bg: '#101822', surface: '#172331', accent: '#38bdf8', ink: '#e4eef7' }
  },
  {
    id: 'nord',
    labelTr: 'Nord',
    labelEn: 'Nord',
    descTr: 'Kuzey buz mavisi ve yumuşak grafit',
    descEn: 'Arctic frost blue and soft graphite',
    lightPreview: { bg: '#eceff4', surface: '#e5e9f0', accent: '#5e81ac', ink: '#2e3440' },
    darkPreview: { bg: '#2e3440', surface: '#3b4252', accent: '#88c0d0', ink: '#eceff4' }
  },
  {
    id: 'midnight',
    labelTr: 'Geceyarısı',
    labelEn: 'Midnight',
    descTr: 'Derin çivit ve yumuşak menekşe vurgusu',
    descEn: 'Deep indigo with soft violet accents',
    lightPreview: { bg: '#f4f2fb', surface: '#e8e4f5', accent: '#7c3aed', ink: '#1d1830' },
    darkPreview: { bg: '#12111d', surface: '#1b192b', accent: '#a78bfa', ink: '#ece9f8' }
  }
] as const

export const APP_FONT_PRESETS: readonly FontPresetMeta[] = [
  {
    id: 'default',
    labelTr: 'Varsayılan (Nitorel)',
    labelEn: 'Default (Nitorel)',
    sampleTr: 'Sıcak arayüz + editoryal başlık',
    sampleEn: 'Warm UI + editorial headings'
  },
  {
    id: 'serif',
    labelTr: 'Serif (Kitap)',
    labelEn: 'Serif (Editorial)',
    sampleTr: 'Fraunces / Georgia okuma odağı',
    sampleEn: 'Fraunces / Georgia reading focus'
  },
  {
    id: 'sans',
    labelTr: 'Sans (Temiz)',
    labelEn: 'Sans (Clean)',
    sampleTr: 'Inter / sistem sans-serif',
    sampleEn: 'Inter / clean system sans'
  },
  {
    id: 'mono',
    labelTr: 'Mono (Kod)',
    labelEn: 'Mono (Technical)',
    sampleTr: 'JetBrains Mono / teknik görünüm',
    sampleEn: 'JetBrains Mono / technical feel'
  }
] as const

export const READER_FONT_SCALES = [0.9, 1, 1.1, 1.25] as const

export const ACCENT_COLOR_SWATCHES = [
  '#c9853e',
  '#2563eb',
  '#2f7d57',
  '#0284c7',
  '#7c3aed',
  '#be123c',
  '#d97706',
  '#0d9488'
] as const

export const DEFAULT_APP_THEME: AppThemeId = 'paper'
export const DEFAULT_APP_FONT: AppFontPreset = 'default'
export const DEFAULT_READER_FONT_SCALE = 1

const VALID_THEME_IDS = new Set<string>(APP_THEME_PRESETS.map((t) => t.id))
const VALID_FONT_IDS = new Set<string>(APP_FONT_PRESETS.map((f) => f.id))
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i

export function normalizeAppTheme(value: unknown): AppThemeId {
  if (typeof value === 'string') {
    const clean = value.trim().toLowerCase()
    if (VALID_THEME_IDS.has(clean)) return clean as AppThemeId
  }
  return DEFAULT_APP_THEME
}

export function normalizeAppFontPreset(value: unknown): AppFontPreset {
  if (typeof value === 'string') {
    const clean = value.trim().toLowerCase()
    if (VALID_FONT_IDS.has(clean)) return clean as AppFontPreset
  }
  return DEFAULT_APP_FONT
}

export function sanitizeAccentColor(value: unknown): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim().toLowerCase()
  if (!trimmed) return ''
  if (HEX_COLOR_RE.test(trimmed)) return trimmed
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`
  }
  return ''
}

export function normalizeReaderFontScale(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num)) return DEFAULT_READER_FONT_SCALE
  let best: number = DEFAULT_READER_FONT_SCALE
  let bestDiff = Infinity
  for (const s of READER_FONT_SCALES) {
    const diff = Math.abs(s - num)
    if (diff < bestDiff) {
      bestDiff = diff
      best = s
    }
  }
  return best
}

export interface ThemeBundlePayload {
  schema: 'nitorel-surf-theme-v1'
  app_style: 'light' | 'dark'
  app_theme: AppThemeId
  app_accent_color: string
  app_font_preset: AppFontPreset
  reader_font_scale: number
}

export function buildThemeBundle(input: {
  app_style?: unknown
  app_theme?: unknown
  app_accent_color?: unknown
  app_font_preset?: unknown
  reader_font_scale?: unknown
}): ThemeBundlePayload {
  return {
    schema: 'nitorel-surf-theme-v1',
    app_style: input.app_style === 'dark' ? 'dark' : 'light',
    app_theme: normalizeAppTheme(input.app_theme),
    app_accent_color: sanitizeAccentColor(input.app_accent_color),
    app_font_preset: normalizeAppFontPreset(input.app_font_preset),
    reader_font_scale: normalizeReaderFontScale(input.reader_font_scale)
  }
}

export function parseThemeBundle(raw: string): ThemeBundlePayload | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    if (
      parsed.schema !== undefined &&
      parsed.schema !== 'nitorel-surf-theme-v1' &&
      parsed.schema !== 'nitorel-surf-settings-v1'
    ) {
      return null
    }
    const source =
      parsed.schema === 'nitorel-surf-settings-v1' &&
      parsed.settings &&
      typeof parsed.settings === 'object'
        ? (parsed.settings as Record<string, unknown>)
        : parsed
    if (
      source.app_theme === undefined &&
      source.app_accent_color === undefined &&
      source.app_font_preset === undefined &&
      source.app_style === undefined
    ) {
      return null
    }
    return buildThemeBundle(source)
  } catch {
    return null
  }
}

export function applyThemeAppearanceToDocument(
  doc: Document | undefined,
  opts: {
    appTheme?: unknown
    accentColor?: unknown
    fontPreset?: unknown
  }
): void {
  if (!doc?.documentElement) return
  const root = doc.documentElement
  root.dataset.nitorelTheme = normalizeAppTheme(opts.appTheme)
  const font = normalizeAppFontPreset(opts.fontPreset)
  if (font === 'default') {
    delete root.dataset.nitorelFont
  } else {
    root.dataset.nitorelFont = font
  }
  const accent = sanitizeAccentColor(opts.accentColor)
  if (accent) {
    root.style.setProperty('--nt-custom-accent', accent)
    root.style.setProperty('--accent', accent)
    root.style.setProperty('--accent-dark', accent)
    root.style.setProperty('--primary', accent)
    root.dataset.nitorelCustomAccent = '1'
  } else {
    root.style.removeProperty('--nt-custom-accent')
    root.style.removeProperty('--accent')
    root.style.removeProperty('--accent-dark')
    root.style.removeProperty('--primary')
    delete root.dataset.nitorelCustomAccent
  }
}
