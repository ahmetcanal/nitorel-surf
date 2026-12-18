/**
 * Pure policy for deciding whether a guest window.open request belongs to an
 * OAuth / SSO sign-in flow that must keep `window.opener` alive in a popup window
 * sharing the opener's session.
 */

const OAUTH_POPUP_HOSTS = new Set([
  'accounts.google.com',
  'appleid.apple.com',
  'login.microsoftonline.com',
  'login.live.com'
])

export function isOAuthPopupUrl(rawUrl: unknown): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl) return false
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return false
    const host = parsed.hostname.toLowerCase()
    if (OAUTH_POPUP_HOSTS.has(host)) return true
    if (host === 'github.com' && parsed.pathname.startsWith('/login/oauth')) return true
    if (/\/(oauth2?|auth\/google|signin\/google|api\/auth\/signin)/i.test(parsed.pathname)) {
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
  if (details.disposition !== 'new-window') return false
  if ((details.frameName ?? '') !== '' || (details.features ?? '') !== '') return true
  return isOAuthPopupUrl(details.url)
}
