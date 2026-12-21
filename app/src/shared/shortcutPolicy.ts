// Shared by the native menu, WebContents input routing and renderer.
export const editableShortcuts = {
  TOGGLE_TAB_ORIENTATION: { combo: 'CmdOrCtrl+Shift+O', label: 'Sekme Düzeni (Dikey / Yatay)' },
  TOGGLE_READER_MODE: { combo: 'Alt+R', label: 'Okuyucu Modu' },
  TOGGLE_COMPACT_MODE: { combo: 'CmdOrCtrl+Alt+C', label: 'Kompakt Mod' },
  TOGGLE_SPLIT_VIEW: { combo: 'CmdOrCtrl+Alt+V', label: 'Bölünmüş Görünüm' },
  OPEN_COMMAND_PALETTE: { combo: 'CmdOrCtrl+Shift+K', label: 'Komut Paleti' },
  OPEN_SCREENSHOT: { combo: 'CmdOrCtrl+Shift+1', label: 'Ekran Görüntüsü' },
  OPEN_READING_LIST: { combo: 'CmdOrCtrl+Shift+B', label: 'Okuma Listesi' },
  FIND_IN_PAGE: { combo: 'CmdOrCtrl+F', label: 'Sayfada Bul' },
  PRINT_PAGE: { combo: 'CmdOrCtrl+P', label: 'Yazdır / PDF' },
  NEW_INCOGNITO_WINDOW: { combo: 'CmdOrCtrl+Shift+P', label: 'Gizli Pencere' },
  OPEN_HISTORY: { combo: 'CmdOrCtrl+Y', label: 'Geçmiş' },
  OPEN_DOWNLOADS: { combo: 'CmdOrCtrl+J', label: 'İndirilenler' },
  OPEN_TAB_SEARCH: { combo: 'CmdOrCtrl+K', label: 'Sekme Arama' },
  AUTOFILL_PASSWORD: { combo: 'CmdOrCtrl+Shift+L', label: 'Şifre Doldur (Kasa)' }
} as const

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
