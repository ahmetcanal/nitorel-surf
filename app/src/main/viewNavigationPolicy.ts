/** Pure navigation & URL boundary helpers (no Electron imports) for main process and tests. */

const EXTERNAL_OPEN_PROTOCOLS = new Set(['http:', 'https:', 'surf:'])
const ALLOWED_WEBVIEW_PROTOCOLS = new Set(['http:', 'https:', 'surf:', 'surflet:'])

/** External URLs passed from OS protocol handlers or second-instance argv must use a safe scheme. */
export function isSafeExternalOpenUrl(url: unknown): url is string {
  if (typeof url !== 'string' || !url) return false
  try {
    const parsed = new URL(url)
    return EXTERNAL_OPEN_PROTOCOLS.has(parsed.protocol)
  } catch {
    return false
  }
}

/** Extract the last launch URL from an Electron argv array, ignoring flags and executable paths. */
export function extractLaunchUrl(argv: readonly string[]): string | null {
  for (let i = argv.length - 1; i >= 1; i--) {
    const arg = argv[i]
    if (!arg || arg.startsWith('-')) continue
    if (isSafeExternalOpenUrl(arg)) return arg
  }
  return null
}

/** Block dangerous schemes when attaching a <webview> tag. */
export function isBlockedWebviewSrc(src: unknown): boolean {
  if (src === undefined || src === null || src === '') return false
  if (typeof src !== 'string') return true
  try {
    const parsed = new URL(src)
    if (parsed.href === 'about:blank') return false
    return !ALLOWED_WEBVIEW_PROTOCOLS.has(parsed.protocol)
  } catch {
    return true
  }
}

/**
 * Privileged surf:// views run with sandbox: false and the resource preload.
 * Any navigation or redirect that crosses the surf:// <-> external boundary must
 * be intercepted and reloaded through loadURL so the WebContentsView is recreated
 * with the matching sandbox and preload.
 */
export function crossesPrivilegedViewBoundary(
  currentUrl: string,
  targetUrl: string,
  isPrivilegedUrl: (url: string) => boolean
): boolean {
  if (!currentUrl || !targetUrl) return false
  return isPrivilegedUrl(currentUrl) !== isPrivilegedUrl(targetUrl)
}

/** Restrict color scheme values before DOM injection. */
export function normalizeColorScheme(value: unknown): 'light' | 'dark' {
  return value === 'dark' ? 'dark' : 'light'
}
