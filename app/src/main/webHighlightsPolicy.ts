import { pickLang } from '../shared/lang.mjs'

/**
 * Pure URL normalization, validation, and Markdown export helpers for
 * Persistent Web Highlights. Pure module (no Electron imports) for Node testing.
 */

export interface WebHighlightRecord {
  id: string
  url: string
  normalizedUrl: string
  title: string
  text: string
  prefix: string
  suffix: string
  color: 'amber' | 'mint' | 'rose'
  createdAt: string
}

export const MAX_HIGHLIGHT_TEXT_LEN = 2000
export const MAX_HIGHLIGHTS_PER_URL = 100
export const MAX_HIGHLIGHTS_TOTAL = 2000

export function normalizeHighlightUrl(rawUrl: string | null | undefined): string | null {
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

export function sanitizeHighlightText(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return ''
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_HIGHLIGHT_TEXT_LEN)
}

export function formatHighlightsAsMarkdown(
  url: string,
  title: string,
  highlights: readonly WebHighlightRecord[]
): string {
  const safeTitle = (title || url).trim()
  const lines = [`# ${safeTitle}`, '', pickLang(`Kaynak: ${url}`, `Source: ${url}`), '']
  for (const h of highlights) {
    lines.push(`> ${h.text}`)
    lines.push('')
  }
  return lines.join('\n').trimEnd() + '\n'
}
