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

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])

/** Opt-in top-level HTTPS-only navigation. No silent HTTP fallback.
 * Non-GET HTTP navigations are denied rather than replayed to another origin.
 * Loopback HTTP (e.g. OAuth callbacks on 127.0.0.1) is exempt from HTTPS upgrade.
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
    if (LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) return {}
    parsed.protocol = 'https:'
    return { redirectURL: parsed.href }
  } catch {
    return { cancel: true }
  }
}
