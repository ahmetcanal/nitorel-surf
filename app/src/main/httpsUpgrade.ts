/**
 * HTTPS-first: an http:// page is tried over HTTPS first. If the HTTPS attempt cannot load
 * (no TLS on that host, a certificate error, a refused connection), the http:// page is
 * loaded instead and the host is remembered for this session, so it is not tried again.
 * The stricter HTTPS-only mode (httpsPolicy.ts) never falls back and takes precedence.
 */

const fallbackHosts = new Set<string>()
/** https URL we produced → the http URL it came from, for the fallback. */
const pendingUpgrades = new Map<string, { httpUrl: string; at: number }>()
const PENDING_TTL_MS = 60_000

/** Local and intranet names rarely have certificates; they are left as they are. */
export function isLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (!host.includes('.') || host.endsWith('.local') || host.endsWith('.lan')) return true
  if (host.endsWith('.internal') || host.endsWith('.home.arpa') || host === 'localhost') return true
  if (host.includes(':')) {
    // IPv6: loopback, link-local and unique-local addresses.
    return host === '::1' || /^(fe80|fc|fd)/.test(host)
  }
  const ipv4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host)
  if (!ipv4) return false
  const [a, b] = [Number(ipv4[1]), Number(ipv4[2])]
  return (
    a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127)
  )
}

/** The https:// URL to try first, or null when this navigation stays as it is. */
export function httpsUpgradeFor(url: string, method: string): string | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== 'http:' || method.toUpperCase() !== 'GET') return null
  if (parsed.username || parsed.password) return null
  // An explicit port other than 80 usually means a service without TLS on that port.
  if (parsed.port && parsed.port !== '80') return null
  const host = parsed.hostname.toLowerCase()
  if (isLocalHost(host) || fallbackHosts.has(host)) return null
  parsed.protocol = 'https:'
  const httpsUrl = parsed.href
  const now = Date.now()
  for (const [key, value] of pendingUpgrades) {
    if (now - value.at > PENDING_TTL_MS) pendingUpgrades.delete(key)
  }
  pendingUpgrades.set(httpsUrl, { httpUrl: url, at: now })
  return httpsUrl
}

/** The page loaded over HTTPS: nothing to fall back from. */
export function httpsUpgradeSucceeded(url: string): void {
  pendingUpgrades.delete(url)
}

/**
 * A main-frame load failed. When it was an upgrade we made, the host is remembered and the
 * http:// URL to load instead is returned. A user-cancelled load (-3) is not a failure.
 */
export function httpsUpgradeFallback(failedUrl: string, errorCode: number): string | null {
  const pending = pendingUpgrades.get(failedUrl)
  if (!pending || errorCode === -3) return null
  pendingUpgrades.delete(failedUrl)
  try {
    fallbackHosts.add(new URL(pending.httpUrl).hostname.toLowerCase())
  } catch {
    return null
  }
  return pending.httpUrl
}

/** For tests. */
export function resetHttpsUpgradeState(): void {
  fallbackHosts.clear()
  pendingUpgrades.clear()
}
