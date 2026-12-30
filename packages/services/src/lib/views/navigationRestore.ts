type NavigationItem = { url: string; title?: string }

export type CompactNavigationEntry = {
  url: string
  title: string
}

export type NavigationSnapshot<T extends NavigationItem> = {
  entries: T[]
  index: number
}

const DEFAULT_MAX_PERSISTED_ENTRIES = 50

/**
 * Electron's `navigationHistory.getAllEntries()` includes Chromium's opaque binary
 * `pageState` blob (often 50-500 KB per SPA tab). Persisting those blobs on every
 * title/URL update stalls JSON serialization, IPC, and SQLite WAL writes.
 * Retain only `{ url, title }` and cap the persisted window around `index`.
 */
export function compactNavigationHistory(
  entries: readonly (NavigationItem | null | undefined)[] | undefined,
  index: number | undefined,
  maxEntries = DEFAULT_MAX_PERSISTED_ENTRIES
): NavigationSnapshot<CompactNavigationEntry> {
  if (!Array.isArray(entries) || entries.length === 0) {
    return { entries: [], index: -1 }
  }

  const limit = Math.max(1, Math.floor(maxEntries))
  const cleaned: CompactNavigationEntry[] = []
  let mappedIndex = -1

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]
    if (!entry || typeof entry.url !== 'string' || !entry.url.trim()) continue
    if (i === index) mappedIndex = cleaned.length
    cleaned.push({
      url: entry.url,
      title: typeof entry.title === 'string' ? entry.title : ''
    })
  }

  if (cleaned.length === 0) {
    return { entries: [], index: -1 }
  }

  if (mappedIndex < 0) {
    mappedIndex = cleaned.length - 1
  }

  if (cleaned.length <= limit) {
    return { entries: cleaned, index: mappedIndex }
  }

  // Keep a sliding window of `limit` entries that always includes `mappedIndex`,
  // biased toward preserving back history while keeping forward entries if present.
  let start = Math.max(0, cleaned.length - limit)
  if (mappedIndex < start) {
    start = mappedIndex
  } else if (mappedIndex >= start + limit) {
    start = mappedIndex - limit + 1
  }
  const end = Math.min(cleaned.length, start + limit)
  return {
    entries: cleaned.slice(start, end),
    index: mappedIndex - start
  }
}

/** Never guess an active entry or discard opaque Electron page-state fields. */
export function validNavigationSnapshot<T extends NavigationItem>(
  entries: T[] | undefined,
  index: number | undefined
): NavigationSnapshot<T> | null {
  if (
    !Array.isArray(entries) ||
    index === undefined ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= entries.length
  )
    return null
  for (const entry of entries) {
    if (!entry || typeof entry.url !== 'string' || !entry.url.trim()) return null
  }
  return { entries, index }
}

export function planNavigationRestore<T extends NavigationItem>(
  url: string | undefined,
  entries: T[] | undefined,
  index: number | undefined
) {
  const history = validNavigationSnapshot(entries, index)
  return { url: history?.entries[history.index].url ?? url, history }
}

/** Only the newest request from a live wrapper may publish a history result. */
export class NavigationReads {
  private revision = 0
  private disposed = false

  begin(): () => boolean {
    const revision = ++this.revision
    return () => !this.disposed && revision === this.revision
  }

  dispose(): void {
    this.disposed = true
    this.revision++
  }
}
