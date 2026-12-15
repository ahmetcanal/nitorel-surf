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
