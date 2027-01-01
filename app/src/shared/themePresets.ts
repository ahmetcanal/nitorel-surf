import type { AppThemeId } from '@deta/types'

export type ThemePresetMeta = {
  id: AppThemeId
  labelTr: string
  labelEn: string
  descTr: string
  descEn: string
  lightPreview: { bg: string; surface: string; accent: string; ink: string }
  darkPreview: { bg: string; surface: string; accent: string; ink: string }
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

export const DEFAULT_APP_THEME: AppThemeId = 'paper'

const VALID_THEME_IDS = new Set<string>(APP_THEME_PRESETS.map((t) => t.id))

export function normalizeAppTheme(value: unknown): AppThemeId {
  if (typeof value === 'string') {
    const clean = value.trim().toLowerCase()
    if (VALID_THEME_IDS.has(clean)) return clean as AppThemeId
  }
  return DEFAULT_APP_THEME
}
