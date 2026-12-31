import { pickLang, type AppLanguage } from '../../../shared/lang.mjs'
import type {
  MarksBookmarkItem,
  MarksCollection,
  SelectionLocation
} from '../../../main/nitorelMarksPolicy'

function extractQuotesFromNote(note: string, maxCount = 3): string[] {
  const clean = note.replace(/\r\n/g, '\n').trim()
  if (!clean) return []
  const blocks = clean.split(/\n\s*---\s*\n/)
  const quotes: string[] = []
  const seen = new Set<string>()
  for (const block of blocks) {
    const quoteLines = block
      .split('\n')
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

export const RESEARCH_DESK_STORAGE_KEY = 'nitorel-research-desk-v1'

export type WorkedSource = {
  collectionId: string | null
  bookmarkId?: string
  url: string
  title: string
  openedAt: number
  location?: SelectionLocation | null
}

export type ResearchDeskWorkspaceState = {
  selectedCollectionId: string | null
  lastOpenedByCollection: Record<string, WorkedSource>
  lastGlobalSource: WorkedSource | null
  quoteLocations: Record<string, SelectionLocation>
  /** Cover look per folder. Kept on this device: the synced folder format only knows a color. */
  covers: Record<string, BookCover>
  /** Dump lists that have a tab in the desk panel, at most MAX_PINNED_DUMPS. */
  pinnedDumpLists: PinnedDump[]
  /** Open tab of the desk panel: FOLDER_TAB or the key of a pinned list. Null: not chosen yet. */
  deskTab: string | null
}

/** A Dump list on the desk: a personal list by name (empty: the inbox) or a shared one by id. */
export type PinnedDump = string | { id: string; name: string }

export const MAX_PINNED_DUMPS = 3
export const FOLDER_TAB = 'folder'

export const pinnedDumpKey = (pin: PinnedDump): string =>
  typeof pin === 'string' ? `list:${pin}` : `shared:${pin.id}`

export const pinnedDumpTitle = (pin: PinnedDump, lang?: AppLanguage): string =>
  typeof pin === 'string' ? pin || pickLang('Gelen kutusu', 'Inbox', lang) : pin.name

function normalizePinnedDump(value: unknown): PinnedDump | null {
  if (typeof value === 'string') return value
  const { id, name } = (value ?? {}) as { id?: unknown; name?: unknown }
  return typeof id === 'string' && id && typeof name === 'string' ? { id, name } : null
}

function normalizePinnedDumps(value: unknown): PinnedDump[] {
  const pins = new Map<string, PinnedDump>()
  for (const entry of Array.isArray(value) ? value : []) {
    const pin = normalizePinnedDump(entry)
    if (pin !== null) pins.set(pinnedDumpKey(pin), pin)
  }
  return [...pins.values()].slice(0, MAX_PINNED_DUMPS)
}

/** The tab to show: the chosen one while it exists, else the first list, else the folder. */
export function resolveDeskTab(state: ResearchDeskWorkspaceState): string {
  const keys = state.pinnedDumpLists.map(pinnedDumpKey)
  if (state.deskTab === FOLDER_TAB || (state.deskTab && keys.includes(state.deskTab))) {
    return state.deskTab
  }
  return keys[0] ?? FOLDER_TAB
}

/** Pins a list and opens its tab. A full desk stays as it is. */
export function pinDump(
  state: ResearchDeskWorkspaceState,
  pin: PinnedDump
): ResearchDeskWorkspaceState {
  const key = pinnedDumpKey(pin)
  const pins = state.pinnedDumpLists
  if (pins.some((p) => pinnedDumpKey(p) === key)) return { ...state, deskTab: key }
  if (pins.length >= MAX_PINNED_DUMPS) return state
  return { ...state, pinnedDumpLists: [...pins, pin], deskTab: key }
}

export function unpinDump(
  state: ResearchDeskWorkspaceState,
  key: string
): ResearchDeskWorkspaceState {
  return {
    ...state,
    pinnedDumpLists: state.pinnedDumpLists.filter((p) => pinnedDumpKey(p) !== key),
    deskTab: state.deskTab === key ? null : state.deskTab
  }
}

/** Takes over the new name of a shared list that was renamed in Dump. */
export function renamePinnedDump(
  state: ResearchDeskWorkspaceState,
  pin: PinnedDump
): ResearchDeskWorkspaceState {
  const key = pinnedDumpKey(pin)
  return {
    ...state,
    pinnedDumpLists: state.pinnedDumpLists.map((p) => (pinnedDumpKey(p) === key ? pin : p))
  }
}

export const COVER_PATTERNS = ['plain', 'lines', 'dots', 'grid'] as const
export type CoverPattern = (typeof COVER_PATTERNS)[number]
export const COVER_ICONS = [
  '⭐',
  '❤️',
  '📚',
  '🎮',
  '🎨',
  '💻',
  '🤖',
  '🎵',
  '🎬',
  '✍️',
  '🛒',
  '💼',
  '🏠',
  '✈️',
  '🍳',
  '🌱'
] as const
export type BookCover = { icon: string; pattern: CoverPattern }

export const DEFAULT_COVER: BookCover = { icon: '', pattern: 'plain' }

function normalizeCovers(raw: unknown): Record<string, BookCover> {
  if (!raw || typeof raw !== 'object') return {}
  const covers: Record<string, BookCover> = {}
  for (const [id, value] of Object.entries(raw as Record<string, Partial<BookCover> | null>)) {
    const icon = COVER_ICONS.find((known) => known === value?.icon) ?? ''
    const pattern = COVER_PATTERNS.find((known) => known === value?.pattern) ?? 'plain'
    if (icon || pattern !== 'plain') covers[id] = { icon, pattern }
  }
  return covers
}

export function resolveCover(state: ResearchDeskWorkspaceState, collectionId: string): BookCover {
  return Object.hasOwn(state.covers, collectionId) ? state.covers[collectionId] : DEFAULT_COVER
}

export type DeskQuoteEntry = {
  quote: string
  bookmarkId: string
  title: string
  url: string
  collectionId: string | null
  location?: SelectionLocation | null
}

export type OpenDeskPanelState =
  | {
      mode: 'notebook'
      collection: MarksCollection
      lastSource: WorkedSource | null
      quotes: DeskQuoteEntry[]
      recentItems: MarksBookmarkItem[]
      bookmarkCount: number
    }
  | {
      mode: 'resume'
      lastSource: WorkedSource
      quotes: DeskQuoteEntry[]
    }
  | {
      mode: 'first-use'
    }

export type DeskCoverPalette = {
  bg: string
  spine: string
  text: string
  ribbon: string
}

const DESK_COVER_PALETTES: DeskCoverPalette[] = [
  { bg: '#47423a', spine: '#221f1a', text: '#fbf6ec', ribbon: '#c9853e' },
  { bg: '#e3bc89', spine: '#5c4424', text: '#1b1712', ribbon: '#6f4e28' },
  { bg: '#504b43', spine: '#26221c', text: '#fbf6ec', ribbon: '#d99a55' },
  { bg: '#e8b9be', spine: '#6f4348', text: '#1b1712', ribbon: '#7c474d' },
  { bg: '#b8d7e8', spine: '#3b5c70', text: '#1b1712', ribbon: '#3b5c70' },
  { bg: '#efe4cf', spine: '#706556', text: '#1b1712', ribbon: '#7c5c36' }
]

/** One cover per folder color, so the color picked is always the color shown. */
const COLLECTION_COLOR_PALETTES = new Map<string, DeskCoverPalette>([
  ['amber', DESK_COVER_PALETTES[1]],
  ['teal', DESK_COVER_PALETTES[4]],
  ['violet', { bg: '#cfc3e6', spine: '#54427a', text: '#1b1712', ribbon: '#6a559a' }],
  ['rose', DESK_COVER_PALETTES[3]],
  ['ink', DESK_COVER_PALETTES[0]]
])

export function createEmptyWorkspaceState(): ResearchDeskWorkspaceState {
  return {
    selectedCollectionId: null,
    lastOpenedByCollection: {},
    lastGlobalSource: null,
    quoteLocations: {},
    covers: {},
    pinnedDumpLists: [],
    deskTab: null
  }
}

export function loadWorkspaceState(
  storage?: Pick<Storage, 'getItem'> | null
): ResearchDeskWorkspaceState {
  if (!storage) return createEmptyWorkspaceState()
  try {
    const raw = storage.getItem(RESEARCH_DESK_STORAGE_KEY)
    if (!raw) return createEmptyWorkspaceState()
    const parsed = JSON.parse(raw) as Partial<ResearchDeskWorkspaceState> & {
      /** 0.2.0-59 kept a single list here. */
      pinnedDumpList?: unknown
    }
    return {
      selectedCollectionId:
        typeof parsed.selectedCollectionId === 'string' && parsed.selectedCollectionId.trim()
          ? parsed.selectedCollectionId
          : null,
      lastOpenedByCollection:
        parsed.lastOpenedByCollection && typeof parsed.lastOpenedByCollection === 'object'
          ? parsed.lastOpenedByCollection
          : {},
      lastGlobalSource:
        parsed.lastGlobalSource && typeof parsed.lastGlobalSource.url === 'string'
          ? parsed.lastGlobalSource
          : null,
      quoteLocations:
        parsed.quoteLocations && typeof parsed.quoteLocations === 'object'
          ? parsed.quoteLocations
          : {},
      covers: normalizeCovers(parsed.covers),
      pinnedDumpLists: normalizePinnedDumps(parsed.pinnedDumpLists ?? [parsed.pinnedDumpList]),
      deskTab: typeof parsed.deskTab === 'string' ? parsed.deskTab : null
    }
  } catch (err) {
    console.error('[researchDesk] stored workspace state is corrupt, starting empty', err)
    return createEmptyWorkspaceState()
  }
}

export function saveWorkspaceState(
  state: ResearchDeskWorkspaceState,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  if (!storage) return
  storage.setItem(RESEARCH_DESK_STORAGE_KEY, JSON.stringify(state))
}

export function quoteLocationKey(url: string, quote: string): string {
  return `${url.trim()}::${quote.replace(/\s+/g, ' ').trim().slice(0, 140)}`
}

export function recordWorkedSource(
  state: ResearchDeskWorkspaceState,
  source: WorkedSource
): ResearchDeskWorkspaceState {
  const nextByCollection = { ...state.lastOpenedByCollection }
  if (source.collectionId) {
    nextByCollection[source.collectionId] = source
  }
  const nextLocations = { ...state.quoteLocations }
  if (source.location && source.location.unambiguous && source.location.exact) {
    nextLocations[quoteLocationKey(source.url, source.location.exact)] = source.location
  }
  return {
    ...state,
    lastOpenedByCollection: nextByCollection,
    lastGlobalSource: source,
    quoteLocations: nextLocations
  }
}

export function resolveCoverPalette(
  color: string | null | undefined,
  index: number
): DeskCoverPalette {
  const raw = (color ?? '').trim().toLowerCase()
  const exact = COLLECTION_COLOR_PALETTES.get(raw)
  if (exact) return exact
  if (raw) {
    if (
      raw.includes('pink') ||
      raw.includes('rose') ||
      raw.startsWith('#f0') ||
      raw.startsWith('#e8b') ||
      raw.startsWith('#f4') ||
      raw.startsWith('#e9')
    ) {
      return DESK_COVER_PALETTES[3]
    }
    if (
      raw.includes('amber') ||
      raw.includes('peach') ||
      raw.includes('gold') ||
      raw.includes('orange') ||
      raw.includes('yellow') ||
      raw.startsWith('#f2') ||
      raw.startsWith('#d9') ||
      raw.startsWith('#e3')
    ) {
      return DESK_COVER_PALETTES[1]
    }
    if (
      raw.includes('blue') ||
      raw.includes('sky') ||
      raw.includes('cyan') ||
      raw.includes('teal') ||
      raw.startsWith('#8f') ||
      raw.startsWith('#5a') ||
      raw.startsWith('#3b') ||
      raw.startsWith('#60')
    ) {
      return DESK_COVER_PALETTES[4]
    }
    if (
      raw.includes('slate') ||
      raw.includes('stone') ||
      raw.includes('gray') ||
      raw.includes('black') ||
      raw.includes('ink') ||
      raw.startsWith('#1b') ||
      raw.startsWith('#2') ||
      raw.startsWith('#3') ||
      raw.startsWith('#4')
    ) {
      return DESK_COVER_PALETTES[0]
    }
  }
  return DESK_COVER_PALETTES[Math.abs(index) % DESK_COVER_PALETTES.length]
}

export function extractQuotesForItems(
  items: MarksBookmarkItem[],
  quoteLocations: Record<string, SelectionLocation>,
  maxCount = 3
): DeskQuoteEntry[] {
  const result: DeskQuoteEntry[] = []
  for (const item of items) {
    const quotes = extractQuotesFromNote(item.note, maxCount - result.length)
    for (const quote of quotes) {
      result.push({
        quote,
        bookmarkId: item.id,
        title: item.title,
        url: item.url,
        collectionId: item.collectionId,
        location: quoteLocations[quoteLocationKey(item.url, quote)] ?? null
      })
      if (result.length >= maxCount) return result
    }
  }
  return result
}

export function filterMarksDesk(
  collections: MarksCollection[],
  items: MarksBookmarkItem[],
  rawQuery: string
): { collections: MarksCollection[]; items: MarksBookmarkItem[] } {
  const query = rawQuery.trim().toLocaleLowerCase('tr')
  if (!query) return { collections, items }

  const matchingItems = items.filter((item) => {
    const haystack = [item.title, item.url, item.note, ...item.tags]
      .join(' ')
      .toLocaleLowerCase('tr')
    return haystack.includes(query)
  })
  const matchedCollectionIds = new Set(
    matchingItems.map((i) => i.collectionId).filter((id): id is string => Boolean(id))
  )

  const matchingCollections = collections.filter(
    (c) => c.name.toLocaleLowerCase('tr').includes(query) || matchedCollectionIds.has(c.id)
  )

  return { collections: matchingCollections, items: matchingItems }
}

export function resolveLastSourceForCollection(
  collectionId: string,
  items: MarksBookmarkItem[],
  workspaceState: ResearchDeskWorkspaceState
): WorkedSource | null {
  const collectionItems = items.filter((item) => item.collectionId === collectionId)
  const recorded = workspaceState.lastOpenedByCollection[collectionId]
  if (recorded) {
    const stillPresent = collectionItems.find(
      (item) =>
        (recorded.bookmarkId && item.id === recorded.bookmarkId) || item.url === recorded.url
    )
    if (stillPresent) {
      return {
        ...recorded,
        bookmarkId: stillPresent.id,
        title: stillPresent.title || recorded.title
      }
    }
  }
  const latest = collectionItems[0]
  if (!latest) return null
  return {
    collectionId,
    bookmarkId: latest.id,
    url: latest.url,
    title: latest.title,
    openedAt: 0
  }
}

export function resolveOpenDeskPanel(
  collections: MarksCollection[],
  items: MarksBookmarkItem[],
  workspaceState: ResearchDeskWorkspaceState
): OpenDeskPanelState {
  const selectedId = workspaceState.selectedCollectionId
  if (selectedId) {
    const collection = collections.find((c) => c.id === selectedId)
    if (collection) {
      const collectionItems = items.filter((item) => item.collectionId === collection.id)
      return {
        mode: 'notebook',
        collection,
        lastSource: resolveLastSourceForCollection(collection.id, items, workspaceState),
        quotes: extractQuotesForItems(collectionItems, workspaceState.quoteLocations, 3),
        recentItems: collectionItems.slice(0, 4),
        bookmarkCount: collectionItems.length
      }
    }
  }

  // No collection selected: show "Kaldığın yer" with the most recent worked real source.
  const globalSource = workspaceState.lastGlobalSource
  if (globalSource) {
    const matched = items.find(
      (item) =>
        (globalSource.bookmarkId && item.id === globalSource.bookmarkId) ||
        item.url === globalSource.url
    )
    if (matched) {
      return {
        mode: 'resume',
        lastSource: {
          ...globalSource,
          bookmarkId: matched.id,
          title: matched.title || globalSource.title,
          collectionId: matched.collectionId
        },
        quotes: extractQuotesForItems(items, workspaceState.quoteLocations, 3)
      }
    }
  }

  const latestItem = items[0]
  if (latestItem) {
    return {
      mode: 'resume',
      lastSource: {
        collectionId: latestItem.collectionId,
        bookmarkId: latestItem.id,
        url: latestItem.url,
        title: latestItem.title,
        openedAt: 0
      },
      quotes: extractQuotesForItems(items, workspaceState.quoteLocations, 3)
    }
  }

  return { mode: 'first-use' }
}

export function formatSourceHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}
