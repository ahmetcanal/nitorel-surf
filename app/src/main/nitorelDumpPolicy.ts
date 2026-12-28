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

export type DumpNote = { id: string; text: string; createdAt: number; done: boolean }

/** Removes the `[[list]]` tag of the list being shown: on its own card it is only noise. */
export function stripDumpListLink(text: string, list: string): string {
  const key = list.trim().toLocaleLowerCase('tr')
  if (!key) return text.trim()
  return text
    .replace(WIKILINK_RE, (match, name: string) =>
      name.trim().toLocaleLowerCase('tr') === key ? '' : match
    )
    .trim()
}

/**
 * Parses GET `/api/dump/one/notes`. Returns null for anything unexpected, so a broken answer is
 * never shown as an empty list. Notes snoozed into the future are left out, as in Dump itself.
 */
export function parseDumpNotes(
  body: unknown,
  list: string,
  now = Date.now()
): { revision: string | null; count: number; notes: DumpNote[] } | null {
  if (!body || typeof body !== 'object') return null
  const data = body as { revision?: unknown; count?: unknown; items?: unknown }
  if (data.revision !== null && typeof data.revision !== 'string') return null
  if (!Number.isSafeInteger(data.count) || !Array.isArray(data.items)) return null
  const notes: DumpNote[] = []
  for (const raw of data.items as Array<Record<string, unknown> | null>) {
    if (
      !raw ||
      typeof raw.id !== 'string' ||
      typeof raw.text !== 'string' ||
      typeof raw.createdAt !== 'number' ||
      typeof raw.done !== 'boolean'
    ) {
      return null
    }
    if (typeof raw.snoozedUntil === 'number' && raw.snoozedUntil > now) continue
    notes.push({
      id: raw.id,
      text: stripDumpListLink(raw.text, list),
      createdAt: raw.createdAt,
      done: raw.done
    })
  }
  return { revision: data.revision, count: data.count as number, notes }
}

const SHARED_ID_RE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export type DumpSharedList = { id: string; name: string }

export const isDumpSharedId = (value: unknown): value is string =>
  typeof value === 'string' && SHARED_ID_RE.test(value)

/** Parses GET `/api/dump/one/shared`. Anything unexpected is dropped. */
export function parseDumpSharedLists(body: unknown): DumpSharedList[] {
  const lists = (body as { lists?: unknown } | null)?.lists
  if (!Array.isArray(lists)) return []
  return lists
    .filter(
      (raw): raw is DumpSharedList =>
        isDumpSharedId(raw?.id) && typeof raw.name === 'string' && raw.name.trim() !== ''
    )
    .slice(0, 100)
    .map(({ id, name }) => ({ id, name: name.trim().slice(0, 120) }))
}

/** True when the server says that the revision the card already shows is still the latest. */
export function isUnchangedDumpAnswer(body: unknown, known: string | undefined): boolean {
  const data = body as { unchanged?: unknown; revision?: unknown } | null
  return known !== undefined && data?.unchanged === true && data.revision === known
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
