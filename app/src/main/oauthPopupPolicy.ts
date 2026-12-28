/**
 * Pure policy for deciding whether a guest window.open request belongs to an
 * OAuth / SSO sign-in flow that must keep `window.opener` alive in a popup window
 * sharing the opener's session.
 */

const OAUTH_POPUP_HOSTS = new Set([
  'accounts.google.com',
  'appleid.apple.com',
  'login.microsoftonline.com',
  'login.live.com',
  'challenges.cloudflare.com'
])

export function isOAuthPopupUrl(rawUrl: unknown): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl) return false
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return false
    const host = parsed.hostname.toLowerCase()
    if (OAUTH_POPUP_HOSTS.has(host)) return true
    if (host === 'github.com' && parsed.pathname.startsWith('/login/oauth')) return true
    if (
      /\/(oauth2?|auth\/google|signin\/google|api\/auth\/signin|authorize\b|sso\/)/i.test(
        parsed.pathname
      )
    ) {
      return true
    }
    return false
  } catch {
    return false
  }
}

export function shouldOpenAuthPopupWindow(details: {
  url: string
  disposition: string
  frameName?: string
  features?: string
}): boolean {
  const frameName = details.frameName ?? ''
  const features = details.features ?? ''
  if (details.disposition === 'new-window') {
    if (frameName !== '' || features !== '') return true
    return isOAuthPopupUrl(details.url)
  }
  // window.open(oauthUrl, 'named_popup') without width/height arrives as foreground-tab
  // with a non-empty frameName (whereas <a target="_blank"> has frameName === '').
  if (
    details.disposition === 'foreground-tab' &&
    frameName !== '' &&
    frameName.toLowerCase() !== '_blank'
  ) {
    return isOAuthPopupUrl(details.url)
  }
  return false
}

/**
 * How an isolated profile or private window handles a page's `window.open`:
 * - `popup`: a sign-in style popup. It opens as a real child window in the same session so that
 *   `window.opener` survives and "Sign in with Google/Apple" can report back to the page.
 * - `tab`: anything else is loaded as a tab (isolated profile) or in place (private window).
 * - `deny`: a blank window that is not a popup has nothing to load.
 * Callers reject internal and malformed URLs with `isBlockedGuestPopup` first.
 * `about:blank` may open as a popup because sign-in libraries open a blank window first and
 * navigate it afterwards; the child window's own navigation guard still applies.
 */
export type IsolatedWindowOpen = 'popup' | 'tab' | 'deny'

export function isolatedWindowOpenDecision(details: {
  url: string
  disposition: string
  frameName?: string
  features?: string
}): IsolatedWindowOpen {
  if (shouldOpenAuthPopupWindow(details)) return 'popup'
  return details.url === 'about:blank' ? 'deny' : 'tab'
}

/** Child window options for an isolated sign-in popup: the opener's own session, no preload. */
export function isolatedPopupWindowOptions<S>(session: S): {
  autoHideMenuBar: boolean
  backgroundColor: string
  webPreferences: {
    session: S
    contextIsolation: boolean
    nodeIntegration: boolean
    sandbox: boolean
    webSecurity: boolean
    webviewTag: boolean
  }
} {
  return {
    autoHideMenuBar: true,
    backgroundColor: '#171513',
    webPreferences: {
      session,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      webviewTag: false
    }
  }
}
