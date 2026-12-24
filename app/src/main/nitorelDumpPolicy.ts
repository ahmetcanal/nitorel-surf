export const DUMP_CAPTURE_TEXT_MAX = 2000
export const DUMP_LIST_NAME_MAX = 80

const WIKILINK_RE = /\[\[([^[\]]+?)\]\]/g

/**
 * Validates and trims a Dump list name following `/api/dump/capture` rules:
 * no brackets, no newlines, not '*', and not the reserved Turkish trash name 'çöp'.
 */
export function sanitizeDumpListName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const name = raw.trim()
  if (!name || name.length > DUMP_LIST_NAME_MAX) return null
  if (name === '*' || name.toLocaleLowerCase('tr') === 'çöp') return null
  if (
    name.includes('[') ||
    name.includes(']') ||
    name.includes('\r') ||
    name.includes('\n') ||
    name.includes('\0')
  ) {
    return null
  }
  return name
}

/**
 * Parses GET `/api/dump/capture` response into clean unique list names (never exposes note bodies).
 */
export function parseDumpCaptureLists(body: unknown): string[] {
  if (!body || typeof body !== 'object') return []
  const lists = (body as { lists?: unknown }).lists
  if (!Array.isArray(lists)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of lists) {
    const clean = sanitizeDumpListName(raw)
    if (!clean) continue
    const key = clean.toLocaleLowerCase('tr')
    if (seen.has(key)) continue
    seen.add(key)
    out.push(clean)
    if (out.length >= 100) break
  }
  return out
}

/**
 * Attaches a `[[ListName]]` link to quick-capture Dump text so `/api/dump/capture`
 * assigns the note to that list (and registers the list if it is new).
 */
export function formatDumpCaptureText(rawText: string, rawList?: string | null): string {
  const cleanBody = rawText.replace(/\r\n?/g, '\n').trim()
  if (!cleanBody) return ''
  const list = sanitizeDumpListName(rawList)
  if (!list) return cleanBody.slice(0, DUMP_CAPTURE_TEXT_MAX)

  const targetKey = list.toLocaleLowerCase('tr')
  for (const match of cleanBody.matchAll(WIKILINK_RE)) {
    const existing = (match[1] ?? '').trim().toLocaleLowerCase('tr')
    if (existing === targetKey) return cleanBody.slice(0, DUMP_CAPTURE_TEXT_MAX)
  }

  const suffix = `\n[[${list}]]`
  const room = Math.max(0, DUMP_CAPTURE_TEXT_MAX - suffix.length)
  return `${cleanBody.slice(0, room).trimEnd()}${suffix}`
}
