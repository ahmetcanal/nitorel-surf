export const FEEDCRUMB_READER = 'https://feedcrumb.secil.studio/reader'

/** Match the application origin, never similarly named hosts. */
export function isFeedcrumbUrl(raw: unknown): boolean {
  if (typeof raw !== 'string') return false
  try {
    const u = new URL(raw)
    return u.origin === 'https://feedcrumb.secil.studio' && !u.username && !u.password
  } catch {
    return false
  }
}

/** Public, canonical Feedcrumb brand asset from its PWA manifest and page head.
 * Keep the URL remote, not bundled, so rebranding at this path propagates.
 * A new hourly cache key permits refreshed assets without constant requests.
 */
export function feedcrumbLogoUrl(now: number): string {
  const url = new URL('/feedcrumb-mark.png', FEEDCRUMB_READER)
  url.searchParams.set('brand', String(Math.floor(now / 3_600_000)))
  return url.href
}

/** Read the published reader title only. No DOM injection, token access or requests.
 * Null means unknown, including navigation outside the exact reader route.
 */
export function readFeedcrumbUnreadCount(rawUrl: unknown, rawTitle: unknown): number | null {
  if (typeof rawUrl !== 'string' || !isFeedcrumbUrl(rawUrl) || typeof rawTitle !== 'string')
    return null
  if (new URL(rawUrl).pathname.replace(/\/+$/, '') !== '/reader') return null
  const title = rawTitle.trim()
  if (title === 'Feedcrumb') return 0
  const match = /^\((\d{1,15})\) Feedcrumb$/.exec(title)
  if (!match) return null
  const count = Number(match[1])
  return Number.isSafeInteger(count) && count >= 0 ? count : null
}
