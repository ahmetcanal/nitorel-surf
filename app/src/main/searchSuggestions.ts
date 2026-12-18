import { session } from 'electron'
import { getUserConfig } from './config'
import { normalizeElectronUserAgent } from './userAgent'
import { buildSearchSuggestionUrl, parseGoogleSuggestions } from './searchSuggestionsPolicy'

const SUGGEST_TIMEOUT_MS = 2500

let suggestSession: Electron.Session | null = null

/**
 * Isolated, in-memory, cookie-free Chromium session for search suggestions so
 * requests never carry user cookies, bypass renderer CSP restrictions cleanly,
 * and never persist cache to disk.
 */
function getSuggestSession(): Electron.Session {
  if (!suggestSession) {
    suggestSession = session.fromPartition('nitorel-suggest', { cache: false })
    suggestSession.setUserAgent(
      normalizeElectronUserAgent(suggestSession.getUserAgent(), false)
    )
    suggestSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))
  }
  return suggestSession
}

export async function fetchSearchSuggestions(rawQuery: string): Promise<string[]> {
  const settings = getUserConfig().settings
  const url = buildSearchSuggestionUrl(
    rawQuery,
    settings?.search_engine,
    settings?.search_suggestions === true
  )
  if (!url) return []

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), SUGGEST_TIMEOUT_MS)
  try {
    const res = await getSuggestSession().fetch(url, {
      method: 'GET',
      credentials: 'omit',
      redirect: 'follow',
      headers: {
        Accept: 'application/json, text/plain, */*',
        'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7'
      },
      signal: controller.signal
    })
    if (!res.ok) {
      await res.body?.cancel().catch(() => {})
      return []
    }
    const json: unknown = await res.json()
    return parseGoogleSuggestions(json, 7)
  } catch {
    return []
  } finally {
    clearTimeout(timer)
  }
}
