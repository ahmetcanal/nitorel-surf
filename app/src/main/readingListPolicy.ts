/**
 * Pure metadata & offline HTML rendering helpers for the Offline Reading List.
 * Pure module (no Electron imports) so it can be unit-tested with Node.
 */

export interface ReadingListEntryMeta {
  id: string
  url: string
  title: string
  site: string
  author: string
  excerpt: string
  readMinutes: number
  savedAt: string
  read: boolean
}

export interface ReadingListArticle extends ReadingListEntryMeta {
  contentHtml: string
  markdown: string
}

export const MAX_READING_LIST_ITEMS = 300

export function normalizeReadingUrl(rawUrl: string | null | undefined): string | null {
  if (typeof rawUrl !== 'string') return null
  try {
    const parsed = new URL(rawUrl.trim())
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    parsed.hash = ''
    return parsed.toString()
  } catch {
    return null
  }
}

export function buildExcerptFromText(plainText: string, maxLen = 180): string {
  const compact = String(plainText ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  if (compact.length <= maxLen) return compact
  return `${compact.slice(0, maxLen - 1).trimEnd()}…`
}
