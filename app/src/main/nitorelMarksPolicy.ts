export const MARKS_NOTE_MAX = 2000
export const MARKS_TITLE_MAX = 300

export type MarksCollection = {
  id: string
  name: string
  parentId: string | null
  color: string | null
}

export type MarksBookmarkItem = {
  id: string
  url: string
  title: string
  note: string
  collectionId: string | null
  tags: string[]
  favorite: boolean
  read: boolean
  readLater: boolean
  archived: boolean
}

export type MarksLibraryResult =
  | {
      ok: true
      revision: number
      count: number
      management: boolean
      collections: MarksCollection[]
      items: MarksBookmarkItem[]
    }
  | {
      ok: false
      reason: 'signed-out' | 'unavailable' | 'failed'
      detail?: string
    }

export type SelectionLocation = {
  exact: string
  prefix: string
  suffix: string
  unambiguous: boolean
}

export type SelectionMarksSaveInput = {
  quote: string
  title: string
  url: string
  comment?: string
  collectionId?: string | null
  location?: SelectionLocation | null
  operationId: string
}

export type SelectionMarksSaveResult =
  | {
      ok: true
      status: 'saved' | 'duplicate' | 'queued'
      bookmarkId: string
      targetKind: 'collection' | 'inbox'
      collectionId: string | null
      collectionName?: string
      warning?: 'collection_assign_failed'
    }
  | {
      ok: false
      reason: 'signed-out' | 'failed'
      detail?: string
    }

export type SelectionDumpSaveInput = {
  quote: string
  title: string
  url: string
  operationId: string
}

export type MarksCollectionCreateResult =
  | { ok: true; revision: number }
  | { ok: false; reason: 'signed-out' | 'conflict' | 'failed'; detail?: string }

export function parseMarksLibraryResponse(status: number, body: unknown): MarksLibraryResult {
  if (status === 401 || status === 409) {
    return { ok: false, reason: 'signed-out', detail: `http_${status}` }
  }
  if (status === 404 || status === 503) {
    return { ok: false, reason: 'unavailable', detail: `http_${status}` }
  }
  if (status !== 200 || !body || typeof body !== 'object') {
    return { ok: false, reason: 'failed', detail: `http_${status}` }
  }

  const raw = body as Record<string, unknown>
  if (
    !Number.isSafeInteger(raw.revision) ||
    !Array.isArray(raw.collections) ||
    !Array.isArray(raw.items)
  ) {
    return { ok: false, reason: 'failed', detail: 'invalid_shape' }
  }

  const collections: MarksCollection[] = []
  const seenCollectionIds = new Set<string>()
  for (const entry of raw.collections) {
    if (!entry || typeof entry !== 'object') continue
    const c = entry as Record<string, unknown>
    if (typeof c.id !== 'string' || !c.id.trim() || typeof c.name !== 'string' || !c.name.trim()) {
      continue
    }
    if (seenCollectionIds.has(c.id)) continue
    seenCollectionIds.add(c.id)
    collections.push({
      id: c.id,
      name: c.name.trim(),
      parentId: typeof c.parentId === 'string' && c.parentId.trim() ? c.parentId : null,
      color: typeof c.color === 'string' && c.color.trim() ? c.color.trim() : null
    })
  }

  const items: MarksBookmarkItem[] = []
  for (const entry of raw.items) {
    if (!entry || typeof entry !== 'object') continue
    const b = entry as Record<string, unknown>
    if (typeof b.id !== 'string' || !b.id.trim() || typeof b.url !== 'string' || !b.url.trim()) {
      continue
    }
    const collectionId =
      typeof b.collectionId === 'string' && b.collectionId.trim() ? b.collectionId : null
    items.push({
      id: b.id,
      url: b.url.trim(),
      title: typeof b.title === 'string' && b.title.trim() ? b.title.trim() : b.url.trim(),
      note: typeof b.note === 'string' ? b.note : '',
      collectionId,
      tags: Array.isArray(b.tags)
        ? b.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        : [],
      favorite: b.favorite === true,
      read: b.read === true,
      readLater: b.readLater === true,
      archived: b.archived === true
    })
  }

  return {
    ok: true,
    revision: raw.revision as number,
    count: Number.isSafeInteger(raw.count) ? (raw.count as number) : items.length,
    management: raw.management === true,
    collections,
    items
  }
}

export function formatSelectionMarksNote(quote: string, comment = ''): string {
  const cleanQuote = quote.replace(/\r\n/g, '\n').trim()
  if (!cleanQuote) return ''
  const cleanComment = comment.replace(/\r\n/g, '\n').trim()
  const quoted = cleanQuote
    .split('\n')
    .map((line) => `> ${line.trim()}`)
    .join('\n')
  if (!cleanComment) return quoted.slice(0, MARKS_NOTE_MAX)
  const suffix = `\n\n${cleanComment}`
  if (suffix.length >= MARKS_NOTE_MAX) {
    return cleanComment.slice(0, MARKS_NOTE_MAX)
  }
  const maxQuoteLen = Math.max(0, MARKS_NOTE_MAX - suffix.length)
  return `${quoted.slice(0, maxQuoteLen).trimEnd()}${suffix}`.slice(0, MARKS_NOTE_MAX)
}

export function mergeSelectionIntoExistingNote(
  existingNote: string,
  newFormattedNote: string
): string {
  const prev = existingNote.trim()
  const next = newFormattedNote.trim()
  if (!next) return prev.slice(0, MARKS_NOTE_MAX)
  if (!prev) return next.slice(0, MARKS_NOTE_MAX)

  const normalize = (s: string) => s.replace(/\s+/g, ' ').trim()
  if (normalize(prev).includes(normalize(next))) {
    return prev.slice(0, MARKS_NOTE_MAX)
  }

  const separator = '\n\n---\n\n'
  const combined = `${next}${separator}${prev}`
  if (combined.length <= MARKS_NOTE_MAX) return combined
  const remaining = MARKS_NOTE_MAX - next.length - separator.length
  if (remaining <= 24) return next.slice(0, MARKS_NOTE_MAX)
  return `${next}${separator}${prev.slice(0, remaining).trimEnd()}`
}

/**
 * Extracts up to `maxCount` real quotes saved in a Marks bookmark note.
 * Ignores bare file-pointer notes generated by the full-page clipper.
 */
export function extractQuotesFromBookmarkNote(note: string, maxCount = 3): string[] {
  const clean = note.replace(/\r\n/g, '\n').trim()
  if (!clean) return []

  const blocks = clean.split(/\n\s*---\s*\n/)
  const quotes: string[] = []
  const seen = new Set<string>()

  for (const block of blocks) {
    const lines = block.split('\n')
    const quoteLines = lines
      .map((l) => l.trim())
      .filter((l) => l.startsWith('>'))
      .map((l) => l.replace(/^>\s?/, '').trim())
      .filter(Boolean)

    if (quoteLines.length > 0) {
      const joined = quoteLines.join(' ').replace(/\s+/g, ' ').trim()
      const key = joined.toLocaleLowerCase('tr')
      if (joined.length >= 3 && !seen.has(key)) {
        seen.add(key)
        quotes.push(joined)
        if (quotes.length >= maxCount) return quotes
      }
    }
  }

  return quotes
}

export type MarksCollectionColor = 'amber' | 'teal' | 'violet' | 'rose'

export type MarksCollectionTreeNode = {
  collection: MarksCollection
  depth: number
  bookmarks: MarksBookmarkItem[]
  children: MarksCollectionTreeNode[]
  totalCount: number
}

export function normalizeMarksCollectionColor(
  color: string | null | undefined
): MarksCollectionColor {
  const c = (color ?? '').trim().toLowerCase()
  if (c === 'teal' || c === 'violet' || c === 'rose' || c === 'amber') return c
  if (c.includes('rose') || c.includes('pink') || c.startsWith('#e8b') || c.startsWith('#f4')) {
    return 'rose'
  }
  if (c.includes('teal') || c.includes('blue') || c.includes('cyan') || c.startsWith('#8f')) {
    return 'teal'
  }
  if (c.includes('violet') || c.includes('purple')) return 'violet'
  return 'amber'
}

/**
 * Checks whether a collection with the same Turkish case-insensitive name already exists
 * under the same parent folder (or globally when `parentId` is omitted).
 */
export function hasDuplicateCollectionName(
  collections: Pick<MarksCollection, 'name' | 'id' | 'parentId'>[],
  candidateName: string,
  parentId?: string | null,
  excludeId?: string | null
): boolean {
  const norm = candidateName.trim().toLocaleLowerCase('tr')
  if (!norm) return false
  const filterByParent = parentId !== undefined
  const targetParent = parentId ?? null
  return collections.some((c) => {
    if (excludeId && c.id === excludeId) return false
    if (filterByParent && (c.parentId ?? null) !== targetParent) return false
    return c.name.trim().toLocaleLowerCase('tr') === norm
  })
}

/**
 * Builds a cycle-safe recursive folder/subfolder tree from Marks collections and active bookmarks.
 * Collections with an unknown/orphan `parentId` or cycle are safely promoted to root.
 */
export function buildMarksCollectionTree(
  collections: MarksCollection[],
  items: MarksBookmarkItem[]
): MarksCollectionTreeNode[] {
  const byId = new Map<string, MarksCollection>()
  for (const col of collections) {
    byId.set(col.id, col)
  }

  const bookmarksByCollection = new Map<string, MarksBookmarkItem[]>()
  for (const item of items) {
    if (item.archived || !item.collectionId) continue
    const list = bookmarksByCollection.get(item.collectionId) ?? []
    list.push(item)
    bookmarksByCollection.set(item.collectionId, list)
  }

  // Detect cycle/orphan parents so every real collection appears once.
  const effectiveParent = new Map<string, string | null>()
  for (const col of collections) {
    let parent =
      col.parentId && byId.has(col.parentId) && col.parentId !== col.id ? col.parentId : null
    const seen = new Set<string>([col.id])
    let cursor = parent
    while (cursor) {
      if (seen.has(cursor)) {
        parent = null
        break
      }
      seen.add(cursor)
      const next = byId.get(cursor)?.parentId ?? null
      cursor = next && byId.has(next) ? next : null
    }
    effectiveParent.set(col.id, parent)
  }

  const childrenMap = new Map<string | null, MarksCollection[]>()
  for (const col of collections) {
    const p = effectiveParent.get(col.id) ?? null
    const list = childrenMap.get(p) ?? []
    list.push(col)
    childrenMap.set(p, list)
  }

  const buildNodes = (parentId: string | null, depth: number): MarksCollectionTreeNode[] => {
    const list = childrenMap.get(parentId) ?? []
    return list.map((collection) => {
      const bookmarks = bookmarksByCollection.get(collection.id) ?? []
      const children = depth < 6 ? buildNodes(collection.id, depth + 1) : []
      const childTotal = children.reduce((sum, ch) => sum + ch.totalCount, 0)
      return {
        collection,
        depth,
        bookmarks,
        children,
        totalCount: bookmarks.length + childTotal
      }
    })
  }

  return buildNodes(null, 0)
}

/**
 * Confirms that a Marks library read-back contains a single record for `bookmarkId`
 * inside `collectionId` whose stored `note` actually carries the selected quote text.
 * Adding a link to a collection does not by itself prove the quote was written.
 */
export function verifyBookmarkHasQuoteInCollection(
  items: MarksBookmarkItem[],
  bookmarkId: string,
  collectionId: string,
  quote: string
): boolean {
  const matches = items.filter((i) => i.id === bookmarkId && i.collectionId === collectionId)
  if (matches.length !== 1) return false
  const stored = matches[0]
  const norm = (s: string) => s.replace(/^>\s?/gm, '').replace(/\s+/g, ' ').trim()
  const needle = norm(quote).slice(0, 120)
  if (!needle) return false
  return norm(stored.note).includes(needle)
}

export type BridgeFetchAnswer = { status: number; body: unknown }

/**
 * Parses a Nitorel bridge HTTP response body without discarding the HTTP status.
 * - Empty body -> `{ status, body: null }`.
 * - Valid JSON -> `{ status, body: parsed }`.
 * - Non-JSON on non-2xx (e.g. 401/403/502 text or HTML) -> preserves `status` so
 *   callers still distinguish auth failures (401/403) and server errors (5xx).
 * - Non-JSON on 2xx -> `{ status: 0, body: 'non_json_response_http_...' }` so a
 *   malformed or HTML 200 response is never mistaken for a successful API reply.
 */
export function parseBridgeFetchAnswer(status: number, text: string): BridgeFetchAnswer {
  if (!text) return { status, body: null }
  try {
    return { status, body: JSON.parse(text) as unknown }
  } catch (error) {
    if (status < 200 || status >= 300) {
      return { status, body: text.slice(0, 200) }
    }
    return { status: 0, body: `non_json_response_http_${status}: ${String(error)}` }
  }
}

/** Interprets a Nitorel auth session response: null on explicit signed-out, throws on errors. */
export function parseNitorelAccountAnswer(
  answer: BridgeFetchAnswer
): { id: string; email: string } | null {
  // Only an explicit auth answer means signed out. Network errors (status 0),
  // 5xx and other statuses are failures and must not masquerade as "signed out".
  if (answer.status === 401 || answer.status === 403) return null
  if (answer.status !== 200) {
    throw new Error(
      `Nitorel session check failed: http_${answer.status} ${String(answer.body ?? '')}`
    )
  }
  const user = (answer.body as { user?: { id?: unknown; email?: unknown } } | null)?.user
  if (!user || typeof user.id !== 'string' || !user.id) return null
  return { id: user.id, email: typeof user.email === 'string' ? user.email : '' }
}

export class OperationDeduplicator<T extends { ok: boolean }> {
  private readonly inFlight = new Map<string, Promise<T>>()
  private readonly completed = new Map<string, { value: T; at: number }>()
  private readonly ttlMs: number

  constructor(ttlMs = 30_000) {
    this.ttlMs = ttlMs
  }

  async run(operationId: string, fn: () => Promise<T>): Promise<T> {
    const key = operationId.trim()
    if (!key) return fn()

    const now = Date.now()
    for (const [k, entry] of this.completed.entries()) {
      if (now - entry.at > this.ttlMs) this.completed.delete(k)
    }

    const done = this.completed.get(key)
    if (done) return done.value

    const existing = this.inFlight.get(key)
    if (existing) return existing

    const promise = fn()
      .then((result) => {
        if (result.ok) {
          this.completed.set(key, { value: result, at: Date.now() })
        }
        return result
      })
      .finally(() => {
        this.inFlight.delete(key)
      })

    this.inFlight.set(key, promise)
    return promise
  }
}
