import { pickLang } from '@deta/utils/i18n'

// Shared by the native menu, WebContents input routing and renderer.
export const editableShortcuts = {
  TOGGLE_TAB_ORIENTATION: {
    combo: 'CmdOrCtrl+Shift+O',
    get label(): string {
      return pickLang('Sekme Düzeni (Dikey / Yatay)', 'Tab Layout (Vertical / Horizontal)')
    }
  },
  TOGGLE_READER_MODE: {
    combo: 'Alt+R',
    get label(): string {
      return pickLang('Okuyucu Modu', 'Reader Mode')
    }
  },
  TOGGLE_COMPACT_MODE: {
    combo: 'CmdOrCtrl+Alt+C',
    get label(): string {
      return pickLang('Kompakt Mod', 'Compact Mode')
    }
  },
  TOGGLE_SPLIT_VIEW: {
    combo: 'CmdOrCtrl+Alt+V',
    get label(): string {
      return pickLang('Bölünmüş Görünüm', 'Split View')
    }
  },
  OPEN_COMMAND_PALETTE: {
    combo: 'CmdOrCtrl+Shift+K',
    get label(): string {
      return pickLang('Komut Paleti', 'Command Palette')
    }
  },
  OPEN_SCREENSHOT: {
    combo: 'CmdOrCtrl+Shift+1',
    get label(): string {
      return pickLang('Ekran Görüntüsü', 'Screenshot')
    }
  },
  OPEN_READING_LIST: {
    combo: 'CmdOrCtrl+Shift+B',
    get label(): string {
      return pickLang('Okuma Listesi', 'Reading List')
    }
  },
  FIND_IN_PAGE: {
    combo: 'CmdOrCtrl+F',
    get label(): string {
      return pickLang('Sayfada Bul', 'Find in Page')
    }
  },
  PRINT_PAGE: {
    combo: 'CmdOrCtrl+P',
    get label(): string {
      return pickLang('Yazdır / PDF', 'Print / PDF')
    }
  },
  NEW_INCOGNITO_WINDOW: {
    combo: 'CmdOrCtrl+Shift+P',
    get label(): string {
      return pickLang('Gizli Pencere', 'Incognito Window')
    }
  },
  OPEN_HISTORY: {
    combo: 'CmdOrCtrl+Y',
    get label(): string {
      return pickLang('Geçmiş', 'History')
    }
  },
  OPEN_DOWNLOADS: {
    combo: 'CmdOrCtrl+J',
    get label(): string {
      return pickLang('İndirilenler', 'Downloads')
    }
  },
  OPEN_TAB_SEARCH: {
    combo: 'CmdOrCtrl+K',
    get label(): string {
      return pickLang('Sekme Arama', 'Tab Search')
    }
  },
  AUTOFILL_PASSWORD: {
    combo: 'CmdOrCtrl+Shift+L',
    get label(): string {
      return pickLang('Şifre Doldur (Kasa)', 'Autofill Password (Vault)')
    }
  }
}

export type EditableShortcut = keyof typeof editableShortcuts
export type ShortcutOverrides = Partial<Record<EditableShortcut, string>>
export const editableActions = Object.keys(editableShortcuts) as EditableShortcut[]

// Keep browser editing, system, workspace and recovery shortcuts reserved.
// Restrict new assignments to modified letters; no plain typing or OS-global hooks.
const reserved = new Set([
  'CmdOrCtrl+Alt+R',
  'CmdOrCtrl+Alt+C',
  'CmdOrCtrl+Alt+V',
  'CmdOrCtrl+Shift+A',
  'CmdOrCtrl+Shift+B',
  'CmdOrCtrl+Shift+C',
  'CmdOrCtrl+Shift+D',
  'CmdOrCtrl+Shift+G',
  'CmdOrCtrl+Shift+H',
  'CmdOrCtrl+Shift+I',
  'CmdOrCtrl+Shift+K',
  'CmdOrCtrl+Shift+M',
  'CmdOrCtrl+Shift+N',
  'CmdOrCtrl+Shift+O',
  'CmdOrCtrl+Shift+P',
  'CmdOrCtrl+Shift+R',
  'CmdOrCtrl+Shift+T',
  'CmdOrCtrl+Shift+W',
  'CmdOrCtrl+Shift+Z'
])
export const assignableCombos = ['Alt', 'Shift']
  .flatMap((mod) => Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ', (key) => `CmdOrCtrl+${mod}+${key}`))
  .filter((combo) => !reserved.has(combo))

export function sanitizeShortcutOverrides(value: unknown): ShortcutOverrides {
  const out: ShortcutOverrides = {}
  const used = new Set<string>()
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out
  for (const action of editableActions) {
    const combo = (value as Record<string, unknown>)[action]
    if (typeof combo !== 'string' || !assignableCombos.includes(combo) || used.has(combo)) continue
    out[action] = combo
    used.add(combo)
  }
  return out
}

export function shortcutCombo(action: EditableShortcut, value: unknown): string {
  return sanitizeShortcutOverrides(value)[action] ?? editableShortcuts[action].combo
}

export function menuShortcutCombo(combo: string, value: unknown): string {
  const action = editableActions.find((action) => editableShortcuts[action].combo === combo)
  return action ? shortcutCombo(action, value) : combo
}

export function matchEditableShortcut(
  input: {
    key: string
    code?: string
    control: boolean
    meta: boolean
    alt: boolean
    shift: boolean
  },
  value: unknown,
  mac = false
): EditableShortcut | undefined {
  if (input.key === 'Dead' || input.key === 'Process' || input.key === 'Unidentified') return
  const key = input.key === '!' && input.code === 'Digit1' ? '1' : input.key.toUpperCase()
  const overrides = sanitizeShortcutOverrides(value)
  return editableActions.find((action) => {
    const parts = (overrides[action] ?? editableShortcuts[action].combo).split('+')
    const expected = parts.pop()?.toUpperCase()
    const primary = parts.includes('CmdOrCtrl')
    return (
      expected === key &&
      input.control === (primary && !mac) &&
      input.meta === (primary && mac) &&
      input.alt === parts.includes('Alt') &&
      input.shift === parts.includes('Shift')
    )
  })
}
