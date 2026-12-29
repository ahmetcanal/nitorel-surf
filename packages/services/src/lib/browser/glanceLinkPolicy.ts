export interface GlanceNewWindowInput {
  url?: string
  disposition?: string
  source?: string
}

const MAX_GLANCE_URL_LENGTH = 4096

const AUTH_OR_PAYMENT_HOST_PATTERNS = [
  /(^|\.)accounts\.google\.com$/i,
  /(^|\.)login\.microsoftonline\.com$/i,
  /(^|\.)login\.live\.com$/i,
  /(^|\.)appleid\.apple\.com$/i,
  /(^|\.)auth0\.com$/i,
  /(^|\.)okta\.com$/i,
  /(^|\.)clerk\.accounts\.dev$/i,
  /(^|\.)challenges\.cloudflare\.com$/i,
  /(^|\.)checkout\.stripe\.com$/i,
  /(^|\.)paypal\.com$/i
]

const AUTH_PATH_PATTERN =
  /\/(oauth2?|auth-bridge|__l5e\/auth|authorize|signin|sign-in|login|sso|saml|callback|checkout)(\/|$|\?)/i

export const SEARCH_ENGINE_HOST_PATTERNS = [
  /(^|\.)google\.[a-z.]{2,}$/i,
  /(^|\.)duckduckgo\.com$/i,
  /(^|\.)bing\.com$/i,
  /(^|\.)search\.brave\.com$/i,
  /(^|\.)kagi\.com$/i,
  /(^|\.)startpage\.com$/i,
  /(^|\.)yandex\.[a-z.]{2,}$/i,
  /(^|\.)perplexity\.ai$/i,
  /(^|\.)ecosia\.org$/i
]

export function normalizeGlancePreviewUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > MAX_GLANCE_URL_LENGTH) return null
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return null

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
  if (!parsed.hostname) return null
  if (parsed.username || parsed.password) return null

  return parsed.toString()
}

export function isAuthOrLocalGlanceExcludedUrl(rawUrl: string): boolean {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return true
  }

  const host = parsed.hostname.toLowerCase()
  if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.local')) {
    return true
  }
  if (AUTH_OR_PAYMENT_HOST_PATTERNS.some((re) => re.test(host))) {
    return true
  }
  if (AUTH_PATH_PATTERN.test(parsed.pathname)) {
    return true
  }
  return false
}

export function isSearchEngineHostname(hostname: string): boolean {
  const host = (hostname || '').toLowerCase()
  return SEARCH_ENGINE_HOST_PATTERNS.some((re) => re.test(host))
}

/**
 * Decides whether a renderer new-window request (e.g. target="_blank" link or cross-site link
 * from a pinned/collection tab) should open in the Glance popup instead of replacing focus
 * with a brand new tab.
 */
export function shouldOpenNewWindowInGlance(
  details: GlanceNewWindowInput,
  enabled = true
): boolean {
  if (!enabled) return false
  if (details.disposition !== 'foreground-tab') return false
  if (details.source !== 'guest-window-open' && details.source !== 'site-lock-navigation') {
    return false
  }
  const safeUrl = normalizeGlancePreviewUrl(details.url)
  if (!safeUrl) return false
  if (isAuthOrLocalGlanceExcludedUrl(safeUrl)) return false
  return true
}

/**
 * Decides whether a plain click on a cross-site editorial link inside an <article>
 * (without target="_blank") should open in Glance instead of navigating away.
 */
export function shouldOpenArticleLinkInGlance(
  pageUrl: string,
  linkUrl: string,
  enabled = true
): boolean {
  if (!enabled) return false
  const safeLink = normalizeGlancePreviewUrl(linkUrl)
  if (!safeLink || isAuthOrLocalGlanceExcludedUrl(safeLink)) return false
  let from: URL
  let to: URL
  try {
    from = new URL(pageUrl)
    to = new URL(safeLink)
  } catch {
    return false
  }
  if (from.protocol !== 'https:' && from.protocol !== 'http:') return false
  const fromHost = from.hostname.toLowerCase()
  const toHost = to.hostname.toLowerCase()
  if (fromHost === 'localhost' || fromHost === '127.0.0.1' || fromHost.endsWith('.local')) {
    return false
  }
  if (isSearchEngineHostname(fromHost)) return false
  // Same root site (e.g. karpathy.medium.com -> medium.com) stays normal navigation.
  const rootOf = (h: string) => {
    const parts = h.replace(/^www\./, '').split('.')
    return parts.length >= 2 ? parts.slice(-2).join('.') : h
  }
  if (rootOf(fromHost) === rootOf(toHost)) return false
  return true
}
