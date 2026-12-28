export interface AddressCompletionCandidate {
  /** Human-readable display without leading scheme (e.g. "github.com/org/repo") */
  display: string
  /** Full navigable URL (e.g. "https://github.com/org/repo") */
  url: string
  /** Exact string to place into the input preserving the user's typed prefix */
  inlineText: string
  /** Source priority rank (lower is higher priority) */
  priority: number
}

export interface AddressCompletionSources {
  collectionUrls?: readonly string[]
  openTabUrls?: readonly string[]
  historyEntries?: readonly (string | { url?: string | null })[]
  builtIns?: readonly string[]
}

export const DEFAULT_ADDRESS_SUGGESTIONS: readonly string[] = [
  'https://nitorel.com',
  'https://marks.nitorel.com/app',
  'https://dump.nitorel.com',
  'https://day.nitorel.com/today',
  'https://github.com',
  'https://x.com',
  'https://youtube.com',
  'https://wikipedia.org',
  'https://reddit.com',
  'https://linkedin.com',
  'https://mail.google.com',
  'https://docs.google.com',
  'https://drive.google.com',
  'https://calendar.google.com',
  'https://translate.google.com',
  'https://notion.so',
  'https://figma.com',
  'https://stackoverflow.com',
  'https://developer.mozilla.org',
  'https://news.ycombinator.com',
  'https://chatgpt.com',
  'https://claude.ai'
]

function stripTrailingSlashes(value: string): string {
  let end = value.length
  while (end > 0 && value.charCodeAt(end - 1) === 47) {
    end -= 1
  }
  return value.slice(0, end)
}

function stripLeadingScheme(value: string): { schemePrefix: string; rest: string } {
  const lower = value.toLowerCase()
  if (lower.startsWith('https://')) {
    return { schemePrefix: value.slice(0, 8), rest: value.slice(8) }
  }
  if (lower.startsWith('http://')) {
    return { schemePrefix: value.slice(0, 7), rest: value.slice(7) }
  }
  return { schemePrefix: '', rest: value }
}

function hasNonHttpScheme(value: string): boolean {
  const lower = value.toLowerCase()
  if (lower.startsWith('http://') || lower.startsWith('https://')) return false
  const colonIdx = value.indexOf(':')
  if (colonIdx <= 0) return false
  const slashIdx = value.indexOf('/')
  if (slashIdx !== -1 && slashIdx < colonIdx) return false
  const afterColon = value.slice(colonIdx + 1)
  if (/^\d+(?:\/|$)/.test(afterColon)) return false
  return true
}

function normalizeCandidateUrl(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed || /\s/.test(trimmed)) return null
  if (hasNonHttpScheme(trimmed)) return null
  const lower = trimmed.toLowerCase()
  if (lower.startsWith('http://') || lower.startsWith('https://')) {
    try {
      const parsed = new URL(trimmed)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
      return parsed.toString()
    } catch {
      return null
    }
  }
  try {
    const parsed = new URL(`https://${trimmed}`)
    if (parsed.protocol !== 'https:' || !parsed.hostname || !parsed.hostname.includes('.')) {
      return null
    }
    return parsed.toString()
  } catch {
    return null
  }
}

export function formatCandidateDisplay(rawUrl: string): string {
  const { rest } = stripLeadingScheme(rawUrl.trim())
  const withoutWww = rest.toLowerCase().startsWith('www.') ? rest.slice(4) : rest
  return stripTrailingSlashes(withoutWww)
}

/**
 * Computes ranked inline URL completions for the address bar.
 * Only matches prefix completions so inline text selection stays predictable.
 */
export function rankAddressCompletions(
  typed: string,
  sources: AddressCompletionSources = {}
): AddressCompletionCandidate[] {
  const trimmed = typed.trimStart()
  if (!trimmed || trimmed.length < 1 || /\s/.test(trimmed)) return []

  if (hasNonHttpScheme(trimmed)) {
    return []
  }

  const { schemePrefix, rest } = stripLeadingScheme(trimmed)
  // If the user only typed "http://" or "https://" so far, wait for at least 1 host char.
  if (schemePrefix && rest.length < 1) return []

  const typedQuery = rest.toLowerCase()
  const typedWwwPrefix = typedQuery.startsWith('www.')

  const buckets: Array<{ priority: number; rawUrls: string[] }> = [
    { priority: 0, rawUrls: [...(sources.collectionUrls ?? [])] },
    { priority: 1, rawUrls: [...(sources.openTabUrls ?? [])] },
    {
      priority: 2,
      rawUrls: (sources.historyEntries ?? [])
        .map((entry) => (typeof entry === 'string' ? entry : (entry?.url ?? '')))
        .filter(Boolean)
    },
    { priority: 3, rawUrls: [...(sources.builtIns ?? DEFAULT_ADDRESS_SUGGESTIONS)] }
  ]

  const bestByKey = new Map<string, AddressCompletionCandidate>()

  const consider = (rawUrl: string, priority: number) => {
    const normalizedUrl = normalizeCandidateUrl(rawUrl)
    if (!normalizedUrl) return

    const { rest: fullRest } = stripLeadingScheme(normalizedUrl)
    const cleanFullRest = stripTrailingSlashes(fullRest)
    const display = formatCandidateDisplay(normalizedUrl)
    if (!display) return

    // Also derive root host candidate from deeper history/tab URLs so typing "gi"
    // offers "github.com" cleanly before deep paths.
    const slashIdx = display.indexOf('/')
    const variants: Array<{
      candidateDisplay: string
      candidateUrl: string
      depthPenalty: number
    }> = [
      {
        candidateDisplay: typedWwwPrefix ? cleanFullRest : display,
        candidateUrl: normalizedUrl,
        depthPenalty: slashIdx === -1 ? 0 : 1
      }
    ]
    if (slashIdx > 0) {
      const rootHost = display.slice(0, slashIdx)
      const proto = normalizedUrl.startsWith('http://') ? 'http://' : 'https://'
      variants.push({
        candidateDisplay: typedWwwPrefix ? `www.${rootHost}` : rootHost,
        candidateUrl: `${proto}${rootHost}/`,
        depthPenalty: 0
      })
    }

    for (const variant of variants) {
      const lowerCand = variant.candidateDisplay.toLowerCase()
      if (!lowerCand.startsWith(typedQuery)) continue
      if (lowerCand.length <= typedQuery.length) continue

      const suffix = variant.candidateDisplay.slice(typedQuery.length)
      const inlineText = `${trimmed}${suffix}`
      const key = variant.candidateDisplay.toLowerCase()
      const rankScore = priority * 10 + variant.depthPenalty

      const existing = bestByKey.get(key)
      if (!existing || rankScore < existing.priority) {
        bestByKey.set(key, {
          display: variant.candidateDisplay,
          url: variant.candidateUrl,
          inlineText,
          priority: rankScore
        })
      }
    }
  }

  for (const bucket of buckets) {
    for (const rawUrl of bucket.rawUrls) {
      consider(rawUrl, bucket.priority)
    }
  }

  return Array.from(bestByKey.values())
    .sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority
      if (a.display.length !== b.display.length) return a.display.length - b.display.length
      return a.display.localeCompare(b.display)
    })
    .slice(0, 8)
}

export function extractHostnamePrefixForHistory(typed: string): string {
  const { rest } = stripLeadingScheme(typed.trim())
  const withoutWww = rest.toLowerCase().startsWith('www.') ? rest.slice(4) : rest
  const slashIdx = withoutWww.indexOf('/')
  return (slashIdx === -1 ? withoutWww : withoutWww.slice(0, slashIdx)).trim().toLowerCase()
}

/** Formats a page title + URL as a safe Markdown link `[Title](URL)`. */
export function formatMarkdownLink(title: string, url: string): string {
  const cleanUrl = (url || '').trim()
  if (!cleanUrl) return ''
  const rawTitle = (title || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const safeTitle = (rawTitle || cleanUrl)
    .replace(/\\/g, '\\\\')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
  return `[${safeTitle}](${cleanUrl})`
}

export type OmniboxMatch =
  | { kind: 'tab'; tabId: string; title: string; url: string; label: string }
  | { kind: 'bookmark'; title: string; url: string; label: string }
  | { kind: 'url'; title: string; url: string; label: string }

export interface OmniboxMatchSources {
  openTabs?: readonly { id: string; title?: string | null; url?: string | null }[]
  activeTabId?: string | null
  bookmarks?: readonly { title?: string | null; url?: string | null }[]
  historyEntries?: readonly { title?: string | null; url?: string | null }[]
}

/**
 * Matches omnibox queries across both titles and URLs of open tabs ("Sekmeye geç"),
 * bookmarks ("Yer imi"), and history entries. Every whitespace-separated token must match.
 */
export function rankOmniboxMatches(
  typed: string,
  sources: OmniboxMatchSources = {}
): OmniboxMatch[] {
  const query = typed.trim().toLocaleLowerCase('tr')
  if (!query) return []
  const tokens = query.split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return []

  const matchesAll = (title: string, url: string) => {
    const hay = `${title} ${url}`.toLocaleLowerCase('tr')
    return tokens.every((tok) => hay.includes(tok))
  }

  const out: OmniboxMatch[] = []
  const seenUrls = new Set<string>()

  // 1. Open tabs (excluding the currently active tab so "Sekmeye geç" is genuinely useful)
  let tabCount = 0
  for (const tab of sources.openTabs ?? []) {
    if (!tab?.id || tab.id === sources.activeTabId) continue
    const rawUrl = (tab.url ?? '').trim()
    if (!/^https?:\/\//i.test(rawUrl)) continue
    const title = (tab.title ?? '').trim() || formatCandidateDisplay(rawUrl)
    if (!matchesAll(title, rawUrl)) continue
    const key = rawUrl.toLowerCase()
    if (seenUrls.has(key)) continue
    seenUrls.add(key)
    out.push({
      kind: 'tab',
      tabId: tab.id,
      title,
      url: rawUrl,
      label: title
    })
    if (++tabCount >= 3) break
  }

  // 2. Bookmarks / Collections (title + URL)
  let bookmarkCount = 0
  for (const bm of sources.bookmarks ?? []) {
    const rawUrl = (bm?.url ?? '').trim()
    if (!/^https?:\/\//i.test(rawUrl)) continue
    const title = (bm?.title ?? '').trim() || formatCandidateDisplay(rawUrl)
    if (!matchesAll(title, rawUrl)) continue
    const key = rawUrl.toLowerCase()
    if (seenUrls.has(key)) continue
    seenUrls.add(key)
    out.push({
      kind: 'bookmark',
      title,
      url: rawUrl,
      label: title
    })
    if (++bookmarkCount >= 3) break
  }

  // 3. History entries (title + URL)
  let histCount = 0
  for (const entry of sources.historyEntries ?? []) {
    const rawUrl = (entry?.url ?? '').trim()
    if (!/^https?:\/\//i.test(rawUrl)) continue
    const title = (entry?.title ?? '').trim() || formatCandidateDisplay(rawUrl)
    if (!matchesAll(title, rawUrl)) continue
    const key = rawUrl.toLowerCase()
    if (seenUrls.has(key)) continue
    seenUrls.add(key)
    out.push({
      kind: 'url',
      title,
      url: rawUrl,
      label: title
    })
    if (++histCount >= 3) break
  }

  return out
}
