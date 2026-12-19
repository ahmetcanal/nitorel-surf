/**
 * Linux proxy choice at startup (no Electron imports; tested by scripts/test-proxy-policy.mjs).
 *
 * Chromium on Linux reads a system proxy from http(s)_proxy / all_proxy or gsettings. A stale
 * or unreachable one (common on tiling setups such as Omarchy) breaks every page, so Nitorel
 * Surf connects directly by default. On a company network that needs the proxy nothing would
 * load, so the user can switch the system proxy on in Settings → Gizlilik, as well as with
 * --use-system-proxy or NITOREL_SURF_SYSTEM_PROXY=1. An explicit --proxy-server or
 * --proxy-pac-url always wins.
 */

export const PROXY_ENV_KEYS = [
  'http_proxy',
  'https_proxy',
  'all_proxy',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'ALL_PROXY'
] as const

export function shouldBypassSystemProxy(input: {
  platform: string
  argv: readonly string[]
  env: Record<string, string | undefined>
  hasExplicitProxySwitch: boolean
  useSystemProxySetting: unknown
}): boolean {
  if (input.platform !== 'linux') return false
  if (input.hasExplicitProxySwitch) return false
  if (input.argv.includes('--use-system-proxy')) return false
  if (input.env.NITOREL_SURF_SYSTEM_PROXY === '1') return false
  return input.useSystemProxySetting !== true
}
