/** Pure site helpers for pinned-tab and collection-site locking (no Electron or DOM imports). */

const MULTI_PART_SECOND_LEVEL = new Set([
  'co',
  'com',
  'org',
  'net',
  'gov',
  'edu',
  'ac',
  'gen',
  'bel',
  'k12'
])

function stripTrailingSlashes(value: string): string {
  let end = value.length
  while (end > 0 && value.charCodeAt(end - 1) === 47) end -= 1
  return end === value.length ? value : value.slice(0, end)
}

function isWebProtocol(protocol: string): boolean {
  return protocol === 'http:' || protocol === 'https:'
}

function isSurfProtocol(protocol: string): boolean {
  return protocol === 'surf:' || protocol === 'surf-internal:'
}

function surfRouteKey(url: URL): string {
  const path = stripTrailingSlashes(url.pathname) || '/'
  return `${url.protocol}//${url.hostname.toLowerCase()}${path}`
}

/** Approximate registrable domain (eTLD+1) without a public suffix list. */
export function siteKeyForHostname(hostname: string): string {
  const host = hostname.toLowerCase().replace(/\.$/, '')
  if (!host || /^[\d.]+$/.test(host) || host.includes(':')) return host
  const labels = host.split('.')
  if (labels.length <= 2) return host
  const tld = labels[labels.length - 1]
  const sld = labels[labels.length - 2]
  const take = tld.length === 2 && MULTI_PART_SECOND_LEVEL.has(sld) ? 3 : 2
  return labels.slice(-take).join('.')
}

/** Extract the registrable domain for an http(s) URL, or null for non-web URLs. */
export function siteKeyForUrl(url: string): string | null {
  if (!url) return null
  try {
    const parsed = new URL(url)
    if (!isWebProtocol(parsed.protocol)) return null
    return siteKeyForHostname(parsed.hostname) || null
  } catch {
    return null
  }
}

export function buildCollectionSiteKeys(urls: Iterable<string>): Set<string> {
  const keys = new Set<string>()
  for (const url of urls) {
    const key = siteKeyForUrl(url)
    if (key) keys.add(key)
  }
  return keys
}

const AUTH_BRIDGE_PATH_RE =
  /(^|\/)(auth-bridge|oauth2?|oidc|sso|saml2?)(\/|$)|(^|\/)__l5e\/auth(\/|$)|(^|\/)auth\/(callback|bootstrap|bridge|redirect|login|signin|authorize|session)(\/|$)|(^|\/)(login|signin)\/oauth(\/|$)/i

const AUTH_RETURN_PARAMS = [
  'return_url',
  'return_to',
  'redirect_uri',
  'redirect_url',
  'callback_url',
  'post_login_redirect_uri'
]

function isHttpUrlValue(value: string): boolean {
  const trimmed = value.trim().toLowerCase()
  return trimmed.startsWith('http://') || trimmed.startsWith('https://')
}

/**
 * Identifies cross-site authentication, SSO, OAuth, or preview auth-bridge handoff URLs
 * (e.g. lovable.dev/auth-bridge?return_url=... or preview--*.lovable.app/__l5e/auth/bootstrap).
 * Site-lock must never intercept or freeze these handoffs, or they drop POST/session state and
 * spawn repeated duplicate "Authenticating..." tabs.
 */
export function isAuthOrRedirectUrl(rawUrl: string): boolean {
  if (!rawUrl) return false
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return false
  }
  if (!isWebProtocol(parsed.protocol)) return false

  if (AUTH_BRIDGE_PATH_RE.test(parsed.pathname)) return true

  for (const param of AUTH_RETURN_PARAMS) {
    const value = parsed.searchParams.get(param)
    if (value && isHttpUrlValue(value)) return true
  }

  if (parsed.searchParams.has('SAMLRequest') || parsed.searchParams.has('SAMLResponse')) {
    return true
  }

  const continueVal = parsed.searchParams.get('continue')
  if (
    continueVal &&
    isHttpUrlValue(continueVal) &&
    /(login|signin|auth|account|session)/i.test(`${parsed.hostname}${parsed.pathname}`)
  ) {
    return true
  }

  return false
}

export function matchesCollectionSite(
  url: string,
  collectionSiteKeys: ReadonlySet<string>
): boolean {
  if (collectionSiteKeys.size === 0) return false
  if (isAuthOrRedirectUrl(url)) return false
  const key = siteKeyForUrl(url)
  return key !== null && collectionSiteKeys.has(key)
}

/**
 * Matches an open tab URL against a saved collection link URL.
 * Prefers exact URL equivalence (ignoring trailing slashes), and for root-path
 * collection links (e.g. https://x.com/) also matches tabs on the same site
 * (e.g. https://x.com/home).
 */
export function matchesCollectionLinkTab(tabUrl: string, itemUrl: string): boolean {
  if (!tabUrl || !itemUrl) return false
  if (stripTrailingSlashes(tabUrl) === stripTrailingSlashes(itemUrl)) return true

  let tab: URL
  let item: URL
  try {
    tab = new URL(tabUrl)
    item = new URL(itemUrl)
  } catch {
    return false
  }

  if (!isWebProtocol(tab.protocol) || !isWebProtocol(item.protocol)) return false

  const tabCanonical = `${tab.protocol}//${tab.host.toLowerCase()}${stripTrailingSlashes(tab.pathname) || '/'}${tab.search}`
  const itemCanonical = `${item.protocol}//${item.host.toLowerCase()}${stripTrailingSlashes(item.pathname) || '/'}${item.search}`
  if (tabCanonical === itemCanonical) return true

  const isItemRoot = (item.pathname === '' || item.pathname === '/') && !item.search && !item.hash
  if (!isItemRoot) return false

  return siteKeyForHostname(tab.hostname) === siteKeyForHostname(item.hostname)
}

/**
 * Locked tabs (pinned tabs and collection-site tabs) stay on their own site/page:
 * - web -> different web site: cross-site
 * - web <-> surf:// (e.g. local notebooks / drafts): cross-site
 * - surf:// -> different surf:// route: cross-site
 * Non-page schemes (mailto:, javascript:, blob:, data:) and blank initial URLs (about:blank)
 * are left alone.
 */
export function isCrossSiteNavigation(currentUrl: string, targetUrl: string): boolean {
  let current: URL
  let target: URL
  try {
    current = new URL(currentUrl)
    target = new URL(targetUrl)
  } catch {
    return false
  }

  const currentIsWeb = isWebProtocol(current.protocol)
  const currentIsSurf = isSurfProtocol(current.protocol)
  if (!currentIsWeb && !currentIsSurf) return false

  const targetIsWeb = isWebProtocol(target.protocol)
  const targetIsSurf = isSurfProtocol(target.protocol)
  if (!targetIsWeb && !targetIsSurf) return false

  if (currentIsWeb && targetIsWeb) {
    if (isAuthOrRedirectUrl(currentUrl) || isAuthOrRedirectUrl(targetUrl)) return false
    return siteKeyForHostname(current.hostname) !== siteKeyForHostname(target.hostname)
  }

  if (currentIsSurf && targetIsSurf) {
    return surfRouteKey(current) !== surfRouteKey(target)
  }

  // Web <-> Surf boundary: never replace a locked web tab with a Surf page or vice versa.
  return true
}
