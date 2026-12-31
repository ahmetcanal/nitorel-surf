import { pickLang } from '../shared/lang.mjs'

export const NITOREL_AUTH_BASE = 'https://auth.nitorel.com'
export const NITOREL_MCP_RESOURCE = 'https://mcp.nitorel.com/mcp'
export const NITOREL_SURF_REDIRECT_URI = 'http://127.0.0.1:47824/surf-callback'
export const NITOREL_SURF_SCOPE = 'openid profile email offline_access sync:vault'

export const OAUTH2_ENDPOINTS = {
  register: `${NITOREL_AUTH_BASE}/api/auth/oauth2/register`,
  authorize: `${NITOREL_AUTH_BASE}/api/auth/oauth2/authorize`,
  token: `${NITOREL_AUTH_BASE}/api/auth/oauth2/token`,
  revoke: `${NITOREL_AUTH_BASE}/api/auth/oauth2/revoke`
} as const

export const LOOPBACK_RESPONSE_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  pragma: 'no-cache',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'content-security-policy':
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
} as const

export function buildAuthorizeUrl(params: {
  clientId: string
  state: string
  codeChallenge: string
  redirectUri?: string
  scope?: string
  resource?: string
}): string {
  const url = new URL(OAUTH2_ENDPOINTS.authorize)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('client_id', params.clientId)
  url.searchParams.set('redirect_uri', params.redirectUri ?? NITOREL_SURF_REDIRECT_URI)
  url.searchParams.set('scope', params.scope ?? NITOREL_SURF_SCOPE)
  url.searchParams.set('state', params.state)
  url.searchParams.set('code_challenge', params.codeChallenge)
  url.searchParams.set('code_challenge_method', 'S256')
  // RFC 8707 audience binding is opt-in: sync.nitorel.com accepts the provider's
  // default (opaque) access tokens, and an MCP-bound audience would be rejected there.
  if (params.resource) url.searchParams.set('resource', params.resource)
  url.searchParams.set('prompt', 'consent')
  return url.toString()
}

export function buildTokenForm(
  base: Record<string, string>,
  resource?: string
): Record<string, string> {
  return resource ? { ...base, resource } : { ...base }
}

export type RevokePayload = {
  token: string
  token_type_hint: 'refresh_token' | 'access_token'
  client_id?: string
}

export function buildRevokePayloads(input: {
  clientId?: string | null
  refreshToken?: string | null
  accessToken?: string | null
}): RevokePayload[] {
  const payloads: RevokePayload[] = []
  const clientId = input.clientId?.trim() || undefined
  const refresh = input.refreshToken?.trim()
  const access = input.accessToken?.trim()
  if (refresh) {
    payloads.push({
      token: refresh,
      token_type_hint: 'refresh_token',
      ...(clientId ? { client_id: clientId } : {})
    })
  }
  if (access) {
    payloads.push({
      token: access,
      token_type_hint: 'access_token',
      ...(clientId ? { client_id: clientId } : {})
    })
  }
  return payloads
}

export function parseLoopbackEndpoint(redirectUri: string = NITOREL_SURF_REDIRECT_URI): {
  host: string
  port: number
  pathname: string
} {
  const parsed = new URL(redirectUri)
  if (parsed.protocol !== 'http:' || parsed.hostname !== '127.0.0.1') {
    throw new Error('OAuth loopback redirect must bind strictly to http://127.0.0.1')
  }
  const port = Number(parsed.port)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error('Invalid OAuth loopback port')
  }
  return { host: parsed.hostname, port, pathname: parsed.pathname }
}

export function parseCallbackRedirect(
  targetUrl: string,
  expectedState: string,
  redirectUri: string = NITOREL_SURF_REDIRECT_URI
):
  | { matched: false }
  | { matched: true; ok: true; code: string }
  | { matched: true; ok: false; error: string } {
  let parsed: URL
  try {
    parsed = new URL(targetUrl)
  } catch {
    return { matched: false }
  }
  if (`${parsed.origin}${parsed.pathname}` !== redirectUri) {
    return { matched: false }
  }
  if (parsed.hash) {
    return { matched: true, ok: false, error: 'unexpected fragment in oauth callback' }
  }
  const params = parsed.searchParams
  const iss = params.get('iss')
  if (iss !== null && iss !== NITOREL_AUTH_BASE && iss !== `${NITOREL_AUTH_BASE}/api/auth`) {
    return { matched: true, ok: false, error: 'issuer mismatch' }
  }
  if (params.get('state') !== expectedState) {
    return { matched: true, ok: false, error: 'state mismatch' }
  }
  const code = params.get('code')?.trim()
  if (!code || code.length > 2048) {
    return { matched: true, ok: false, error: params.get('error') || 'denied' }
  }
  return { matched: true, ok: true, code }
}

export function isGoogleSignInUrl(targetUrl: string): boolean {
  try {
    const parsed = new URL(targetUrl)
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname.toLowerCase() === 'accounts.google.com' &&
      !parsed.username &&
      !parsed.password
    )
  } catch {
    return false
  }
}

export function isGoogleRejectedUrl(targetUrl: string): boolean {
  if (!isGoogleSignInUrl(targetUrl)) return false
  try {
    const parsed = new URL(targetUrl)
    return /\/signin\/rejected\b/i.test(parsed.pathname)
  } catch {
    return false
  }
}

export function isSafeAuthorizeReturnUrl(targetUrl: string): boolean {
  try {
    const parsed = new URL(targetUrl)
    const expected = new URL(OAUTH2_ENDPOINTS.authorize)
    return (
      parsed.origin === expected.origin &&
      parsed.pathname === expected.pathname &&
      !parsed.username &&
      !parsed.password
    )
  } catch {
    return false
  }
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch
  )
}

const AUTH_PAGE_STYLE = `body{font:15px/1.55 system-ui,-apple-system,Segoe UI,sans-serif;background:#fbf6ec;color:#1b1712;margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;box-sizing:border-box}
main{background:#fffdf9;border:1.5px solid #1b1712;border-radius:16px;box-shadow:0 4px 0 #1b1712;max-width:420px;width:100%;padding:26px}
h1{font-size:1.2rem;margin:0 0 10px;line-height:1.3}
p{margin:0 0 14px;color:#4a463f}
.btn{display:inline-block;width:100%;box-sizing:border-box;text-align:center;text-decoration:none;font-weight:600;padding:11px 14px;border-radius:10px;background:#f2c48d;color:#1b1712;border:1.5px solid #1b1712;margin-top:6px}
.btn:hover{filter:brightness(.97)}`

function renderStaticAuthPage(title: string, body: string): string {
  const htmlLang = pickLang('tr', 'en')
  return `<!doctype html><html lang="${htmlLang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · Nitorel Surf</title><style>${AUTH_PAGE_STYLE}</style></head><body><main>${body}</main></body></html>`
}

export function renderExternalBrowserWaitingHtml(
  authorizeUrl: string,
  browserLabel = pickLang('sistem tarayıcısı', 'system browser')
): string {
  const safeLabel = escapeHtml(browserLabel)
  const fallbackLink = isSafeAuthorizeReturnUrl(authorizeUrl)
    ? `<a class="btn" href="${escapeHtml(authorizeUrl)}">${pickLang(
        'E-posta ile 6 haneli kodla devam et',
        'Continue with a 6-digit email code'
      )}</a>`
    : ''
  return renderStaticAuthPage(
    pickLang('Tarayıcıda giriş bekleniyor', 'Waiting for browser sign-in'),
    `<h1>${pickLang('Google girişi harici tarayıcıda açıldı', 'Google sign-in opened in an external browser')}</h1>
<p>${pickLang(
      `Google, gömülü uygulamalardan doğrudan oturum açmaya izin vermediği için giriş sayfası <strong>${safeLabel}</strong> ile açıldı.`,
      `Because Google does not allow direct sign-in from embedded apps, the sign-in page was opened in <strong>${safeLabel}</strong>.`
    )}</p>
<p>${pickLang(
      'Orada oturum açıp izni onayladığında Nitorel Surf kendiliğinden bağlanacak. İstersen aşağıdan e-posta koduyla doğrudan Surf içinden de giriş yapabilirsin.',
      'Once you sign in and approve access there, Nitorel Surf will connect automatically. You can also sign in directly inside Surf using an email code below.'
    )}</p>
${fallbackLink}`
  )
}

export function renderLoopbackCallbackHtml(ok: boolean): string {
  return renderStaticAuthPage(
    ok
      ? pickLang('Giriş tamamlandı', 'Sign-in complete')
      : pickLang('Giriş tamamlanamadı', 'Sign-in failed'),
    ok
      ? `<h1>${pickLang('Nitorel Surf hesabına bağlandı', 'Connected to your Nitorel Surf account')}</h1>
<p>${pickLang('Bu sekmeyi kapatıp Nitorel Surf penceresine dönebilirsin.', 'You can close this tab and return to Nitorel Surf.')}</p>`
      : `<h1>${pickLang('Oturum doğrulaması tamamlanamadı', 'Could not complete authentication')}</h1>
<p>${pickLang('Bu sekmeyi kapatıp Nitorel Surf içinden tekrar giriş deneyebilirsin.', 'You can close this tab and try signing in again from Nitorel Surf.')}</p>`
  )
}

export function renderGoogleBlockedFallbackHtml(authorizeUrl: string): string {
  const retryLink = isSafeAuthorizeReturnUrl(authorizeUrl)
    ? `<a class="btn" href="${escapeHtml(authorizeUrl)}">${pickLang(
        'E-posta ile kod gönder seçeneğine dön',
        'Back to email code sign-in'
      )}</a>`
    : ''
  return renderStaticAuthPage(
    pickLang('Google girişi engellendi', 'Google sign-in blocked'),
    `<h1>${pickLang('Google bu oturumu güvenlik nedeniyle reddetti', 'Google rejected this sign-in for security reasons')}</h1>
<p>${pickLang('Google gömülü tarayıcı pencerelerinde doğrudan oturum açmaya izin vermiyor.', 'Google does not allow direct sign-in inside embedded browser windows.')}</p>
<p>${pickLang(
      'Giriş ekranındaki <strong>E-posta ile kod gönder</strong> seçeneğiyle aynı Nitorel hesabınıza 6 haneli kodla doğrudan Surf içinden hemen giriş yapabilirsiniz.',
      'You can sign in to the same Nitorel account right away inside Surf using a 6-digit code via <strong>Send code by email</strong>.'
    )}</p>
${retryLink}`
  )
}
