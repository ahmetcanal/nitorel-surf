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

export const LOOPBACK_RESPONSE_HEADERS = Object.freeze({
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'content-security-policy':
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
})

export function parseLoopbackEndpoint(redirectUri: string = NITOREL_SURF_REDIRECT_URI): {
  host: string
  port: number
  pathname: string
} {
  const parsed = new URL(redirectUri)
  if (parsed.protocol !== 'http:' || parsed.hostname !== '127.0.0.1' || !parsed.port) {
    throw new Error('redirect_uri must be an explicit 127.0.0.1 loopback URL')
  }
  const port = Number(parsed.port)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error('redirect_uri loopback port is out of range')
  }
  return { host: parsed.hostname, port, pathname: parsed.pathname }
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

function escapeHtmlAttr(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch
  )
}

const AUTH_PAGE_STYLE = `body{font:15px/1.55 system-ui,-apple-system,Segoe UI,sans-serif;background:#fbf6ec;color:#1b1712;margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;box-sizing:border-box}
main{background:#fffdf9;border:1.5px solid #1b1712;border-radius:16px;box-shadow:0 4px 0 #1b1712;max-width:420px;width:100%;padding:26px}
h1{font-size:1.2rem;margin:0 0 10px;line-height:1.3}
p{margin:0 0 14px;color:#4a463f}
.hint{font-size:.86rem;color:#6b655b}
.btn{display:inline-block;width:100%;box-sizing:border-box;text-align:center;text-decoration:none;font-weight:600;padding:11px 14px;border-radius:10px;background:#f2c48d;color:#1b1712;border:1.5px solid #1b1712;margin-top:6px}
.btn:hover{filter:brightness(.97)}`

function renderStaticAuthPage(title: string, body: string): string {
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · Nitorel Surf</title><style>${AUTH_PAGE_STYLE}</style></head><body><main>${body}</main></body></html>`
}

export function renderLoopbackCallbackHtml(ok: boolean): string {
  return ok
    ? renderStaticAuthPage(
        'Giriş tamamlandı',
        '<h1>Nitorel Surf hesabınız bağlandı</h1><p>Giriş başarıyla tamamlandı. Bu sekmeyi kapatıp Nitorel Surf penceresine dönebilirsiniz.</p>'
      )
    : renderStaticAuthPage(
        'Giriş tamamlanamadı',
        '<h1>Giriş işlemi tamamlanamadı</h1><p>Bu sekmeyi kapatıp Nitorel Surf içinden girişi yeniden başlatabilirsiniz.</p>'
      )
}

export function renderExternalBrowserWaitingHtml(authorizeUrl: string): string {
  const retryLink = isSafeAuthorizeReturnUrl(authorizeUrl)
    ? `<a class="btn" href="${escapeHtmlAttr(authorizeUrl)}">E-posta kodu ile bu pencerede devam et</a>`
    : ''
  return renderStaticAuthPage(
    'Tarayıcıda giriş bekleniyor',
    `<h1>Google girişi tarayıcınızda açıldı</h1>
<p>Google, gömülü uygulama pencerelerinde oturum açmayı engellediği için giriş sayfası sistem tarayıcınızda açıldı.</p>
<p>Tarayıcınızda <strong>Google ile devam et</strong> → <strong>İzin ver</strong> adımlarını tamamladığınızda Nitorel Surf otomatik olarak bağlanacak.</p>
${retryLink}
<p class="hint">Vazgeçmek için bu pencereyi kapatabilirsiniz.</p>`
  )
}

export function renderGoogleBlockedFallbackHtml(authorizeUrl: string): string {
  const retryLink = isSafeAuthorizeReturnUrl(authorizeUrl)
    ? `<a class="btn" href="${escapeHtmlAttr(authorizeUrl)}">E-posta ile kod gönder seçeneğine dön</a>`
    : ''
  return renderStaticAuthPage(
    'Google girişi engellendi',
    `<h1>Google bu pencerede girişe izin vermedi</h1>
<p>Google’ın gömülü tarayıcı kısıtı nedeniyle bu pencerede doğrudan Google girişi yapılamıyor.</p>
<p>Giriş ekranındaki <strong>E-posta ile kod gönder</strong> seçeneğiyle aynı Nitorel hesabınıza 6 haneli kodla hemen giriş yapabilirsiniz.</p>
${retryLink}`
  )
}
