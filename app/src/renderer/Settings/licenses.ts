export type License = { name: string; version: string; license: string; text: string }

/**
 * Entries are separated by a dashed line, but license texts contain dashed lines too. Only one that
 * is followed by the next entry's `Name:` ends an entry.
 */
export const LICENSE_ENTRY_SEPARATOR = /\n-{3,}\n+(?=Name: )/

/**
 * The bundled list is a few MB with ~2000 entries, repeated per bundle (main, preload, renderer) and
 * per license of a package. Rendering it as one <pre> froze the window; this parses it once, joins
 * the different texts of one package and leaves showing a text until its entry is opened.
 */
export function parseLicenses(raw: string): License[] {
  const seen = new Map<string, License & { texts: string[] }>()
  for (const block of raw.replace(/\r\n/g, '\n').split(LICENSE_ENTRY_SEPARATOR)) {
    const name = block.match(/^Name:\s*(.+)$/m)?.[1]?.trim()
    if (!name) continue
    const version = block.match(/^Version:\s*(.+)$/m)?.[1]?.trim() ?? ''
    const license = block.match(/^License:\s*(.+)$/m)?.[1]?.trim() ?? ''
    const text = block
      .split(/\n={3,}\n/)
      .slice(1)
      .join('\n')
      .replace(/\n-{3,}\s*$/, '')
      .trim()
    const key = `${name}@${version}`
    const entry = seen.get(key)
    if (!entry) seen.set(key, { name, version, license, text, texts: [text] })
    else if (text && !entry.texts.includes(text)) entry.texts.push(text)
  }
  return [...seen.values()]
    .map(({ texts, ...entry }) => ({ ...entry, text: texts.filter(Boolean).join('\n\n') }))
    .sort((a, b) => a.name.localeCompare(b.name))
}
