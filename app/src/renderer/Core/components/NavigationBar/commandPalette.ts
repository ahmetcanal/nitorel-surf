export type PaletteCommand = {
  id: string
  title: string
  subtitle: string
  shortcut?: string
  keywords?: string[]
  category: 'Görünüm' | 'Sekme' | 'Çalışma Alanı' | 'Nitorel' | 'Araçlar'
  run: () => unknown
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
    const category = normalizeTurkish(cmd.category)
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
