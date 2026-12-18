const MAX_QUERY_CHARS = 200
const DEFAULT_MAX_SUGGESTIONS = 7

/**
 * Pure policy for address-bar and new-tab search suggestions (no Electron imports).
 *
 * Suggestions are strictly opt-in (`enabled === true`) and only ever contact the
 * engine the user picked (currently Google). URLs, internal schemes, and bang
 * shortcuts are never sent to the suggestion endpoint.
 */
export function buildSearchSuggestionUrl(
  rawQuery: string,
  engineKey: string | undefined | null,
  enabled: boolean
): string | null {
  if (!enabled) return null
  if (engineKey !== 'google') return null

  const query = typeof rawQuery === 'string' ? rawQuery.trim() : ''
  if (!query || query.length > MAX_QUERY_CHARS) return null

  // Never leak URLs, internal protocols, file paths, or explicit bang queries.
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(query)) return null
  if (/^(surf|file|about|chrome|javascript|data|mailto):/i.test(query)) return null
  if (/^[@!]/.test(query)) return null
  if (/^localhost(:\d+)?(\/|$)/i.test(query)) return null

  return `https://suggestqueries.google.com/complete/search?client=firefox&hl=tr&q=${encodeURIComponent(query)}`
}

/**
 * Parses Google's OpenSearch (`client=firefox`) JSON response `[query, [suggestions...]]`.
 */
export function parseGoogleSuggestions(
  json: unknown,
  maxItems: number = DEFAULT_MAX_SUGGESTIONS
): string[] {
  if (!Array.isArray(json) || !Array.isArray(json[1])) return []
  const limit = Math.max(1, Math.min(12, Math.floor(maxItems)))
  const seen = new Set<string>()
  const out: string[] = []

  for (const item of json[1]) {
    if (typeof item !== 'string') continue
    const clean = item.trim()
    if (!clean) continue
    const key = clean.toLocaleLowerCase('tr')
    if (seen.has(key)) continue
    seen.add(key)
    out.push(clean)
    if (out.length >= limit) break
  }

  return out
}
