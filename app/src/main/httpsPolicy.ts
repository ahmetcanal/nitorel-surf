export const UNSAFE_SECURITY_SWITCHES = [
  'no-sandbox',
  'disable-web-security',
  'ignore-certificate-errors',
  'ignore-certificate-errors-spki-list',
  'allow-insecure-localhost',
  'allow-running-insecure-content',
  'disable-site-isolation-trials',
  // A DevTools endpoint gives any local process full control of every tab and its cookies.
  'remote-debugging-port',
  'remote-debugging-pipe'
] as const

function isLocalOrLanHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (!host) return false
  if (
    host === 'localhost' ||
    host === '::1' ||
    !host.includes('.') ||
    host.endsWith('.local') ||
    host.endsWith('.lan') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa')
  ) {
    return true
  }
  if (host.includes(':')) {
    return /^(fe80|fc|fd)/.test(host)
  }
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host)
  if (!m) return false
  const a = Number(m[1])
  const b = Number(m[2])
  return (
    a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127)
  )
}

/** Opt-in top-level HTTPS-only navigation. No silent HTTP fallback.
 * Non-GET HTTP navigations are denied rather than replayed to another origin.
 * Local/LAN HTTP (e.g. OAuth callbacks on 127.0.0.1 or self-hosted SearXNG on localhost/LAN)
 * is exempt from HTTPS upgrade.
 * Non-HTTP schemes continue through the separate protocol policy.
 */
export function httpsNavigationDecision(
  url: string,
  method: string
): { cancel?: boolean; redirectURL?: string } {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:') return {}
    if (method.toUpperCase() !== 'GET' || parsed.username || parsed.password) {
      return { cancel: true }
    }
    if (isLocalOrLanHost(parsed.hostname)) return {}
    parsed.protocol = 'https:'
    return { redirectURL: parsed.href }
  } catch {
    return { cancel: true }
  }
}
