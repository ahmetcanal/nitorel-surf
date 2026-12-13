/** Pure site helpers for pinned-tab site locking (no Electron or DOM imports). */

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

/**
 * Pinned tabs stay on their own site: a page-initiated top-level navigation from one
 * http(s) site to a different http(s) site should open in a new tab instead.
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
  const web = (u: URL) => u.protocol === 'http:' || u.protocol === 'https:'
  if (!web(current) || !web(target)) return false
  return siteKeyForHostname(current.hostname) !== siteKeyForHostname(target.hostname)
}
