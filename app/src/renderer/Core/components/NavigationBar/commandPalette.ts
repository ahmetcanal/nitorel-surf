import { pickLang, type AppLanguage } from '../../../../shared/lang.mjs'

export type PaletteCommandCategory =
  | 'Görünüm'
  | 'Sekme'
  | 'Çalışma Alanı'
  | 'Nitorel'
  | 'Araçlar'
  | 'View'
  | 'Tab'
  | 'Workspace'
  | 'Tools'

export type PaletteCommand = {
  id: string
  title: string
  subtitle: string
  shortcut?: string
  keywords?: string[]
  category: PaletteCommandCategory
  run: () => unknown
}

export function localizePaletteCategory(
  category: PaletteCommandCategory,
  lang?: AppLanguage
): string {
  switch (category) {
    case 'Görünüm':
    case 'View':
      return pickLang('Görünüm', 'View', lang)
    case 'Sekme':
    case 'Tab':
      return pickLang('Sekme', 'Tab', lang)
    case 'Çalışma Alanı':
    case 'Workspace':
      return pickLang('Çalışma Alanı', 'Workspace', lang)
    case 'Araçlar':
    case 'Tools':
      return pickLang('Araçlar', 'Tools', lang)
    case 'Nitorel':
      return 'Nitorel'
  }
}

export type ParsedPaletteQuery = {
  commandsOnly: boolean
  needle: string
}

export function normalizeTurkish(value: string): string {
  return value.trim().toLocaleLowerCase('tr')
}

export function parsePaletteQuery(raw: string): ParsedPaletteQuery {
  const trimmed = raw.trimStart()
  if (trimmed.startsWith('>')) {
    return {
      commandsOnly: true,
      needle: normalizeTurkish(trimmed.slice(1))
    }
  }
  return {
    commandsOnly: false,
    needle: normalizeTurkish(trimmed)
  }
}

export function filterPaletteCommands(
  commands: readonly PaletteCommand[],
  needle: string
): PaletteCommand[] {
  const q = normalizeTurkish(needle)
  if (!q) return [...commands]
  const tokens = q.split(/\s+/).filter(Boolean)

  const scored: { cmd: PaletteCommand; score: number }[] = []
  for (const cmd of commands) {
    const title = normalizeTurkish(cmd.title)
    const subtitle = normalizeTurkish(cmd.subtitle)
    const category = `${normalizeTurkish(cmd.category)} ${normalizeTurkish(localizePaletteCategory(cmd.category))}`
    const kw = (cmd.keywords ?? []).map(normalizeTurkish).join(' ')
    const hay = `${title} ${subtitle} ${category} ${kw}`
    if (!tokens.every((t) => hay.includes(t))) continue

    let score = 0
    if (title.startsWith(q)) score += 100
    else if (title.includes(q)) score += 60
    else if (kw.includes(q)) score += 40
    else score += 20
    scored.push({ cmd, score })
  }

  scored.sort((a, b) => b.score - a.score)
  return scored.map((entry) => entry.cmd)
}

/**
 * Mouse selection only follows a real pointer move. Chromium sends mouse events when the list
 * re-renders under a still cursor (every keystroke changes the results), which used to move the
 * selection onto whatever row was under the cursor, so Enter ran that row instead of the first
 * match for what was typed. `reset()` after typing or arrow keys; the next pointer event only
 * records the position, and a later one at a new position selects.
 */
export function createPointerSelectGuard(): {
  moved(x: number, y: number): boolean
  reset(): void
} {
  let last: { x: number; y: number } | null = null
  return {
    moved(x: number, y: number): boolean {
      const moved = last !== null && (last.x !== x || last.y !== y)
      last = { x, y }
      return moved
    },
    reset() {
      last = null
    }
  }
}
