import { BrowserWindow, app, safeStorage, session, shell } from 'electron'
import { createHash, randomBytes } from 'crypto'
import { promises as fs } from 'fs'
import http from 'http'
import path from 'path'
import { useLogScope } from '@deta/utils'
import { pickLang } from '@deta/utils/i18n'
import { isMarksVaultPath, isSurfVaultPath } from './nitorelVaultPath'
import { isDefaultBrowser } from './utils'
import { attachChromeContextMenu } from './contextMenu'
import {
  launchExternalOAuthTarget,
  resolveExternalOAuthTarget,
  type ExternalBrowserTarget
} from './externalOAuthBrowser'
import {
  LOOPBACK_RESPONSE_HEADERS,
  NITOREL_AUTH_BASE,
  NITOREL_MCP_RESOURCE,
  NITOREL_SURF_REDIRECT_URI,
  NITOREL_SURF_SCOPE,
  OAUTH2_ENDPOINTS,
  buildAuthorizeUrl,
  buildRevokePayloads,
  buildTokenForm,
  isGoogleRejectedUrl,
  isGoogleSignInUrl,
  parseCallbackRedirect,
  parseLoopbackEndpoint,
  renderExternalBrowserWaitingHtml,
  renderGoogleBlockedFallbackHtml,
  renderLoopbackCallbackHtml
} from './nitorelOAuthPolicy'

/*
 * Nitorel account in Nitorel Surf: one sign-in for the browser and for Surf's own features.
 *
 * Same OAuth server as the Nitorel Linux app and MCP clients (auth.nitorel.com, Better Auth
 * `mcp` plugin, PKCE required, consent screen always shown). The authorize page opens in a Surf
 * window on the `persist:horizon` session, so:
 *   - a user already signed in at nitorel.com only approves the consent screen, and
 *   - signing in there also sets the .nitorel.com cookie the Dump/Marks bridge uses.
 * The redirect to the loopback URI is caught in that window before any request leaves it, so
 * no local port is opened. Tokens stay in this process, encrypted with safeStorage when the OS
 * offers it (else a 0600 file, like the Linux app). Renderers only get the account summary and
 * a narrow sync proxy limited to the vault's `Surf/` folder.
 */

const log = useLogScope('Nitorel Account')

const AUTH_BASE = NITOREL_AUTH_BASE
const SYNC_BASE = 'https://sync.nitorel.com'
export const NITOREL_PRICING = 'https://nitorel.com/fiyatlandirma'
// Matched exactly by the server; never served, the sign-in window stops before loading it.
const REDIRECT_URI = NITOREL_SURF_REDIRECT_URI
const SCOPE = NITOREL_SURF_SCOPE
const CLIENT_NAME = 'Nitorel Surf'
const CREDS_FILE = 'nitorel-account.bin'
const REQUEST_TIMEOUT_MS = 20_000
const MAX_FILE_BYTES = 2 * 1024 * 1024

type Credentials = {
  client_id: string
  user_id: string
  email: string
  name: string
  picture?: string
  access_token: string
  refresh_token: string | null
  /** Unix seconds. */
  expires_at: number
  /**
   * Which registration endpoint issued `client_id`. Clients from the retired
   * `/api/auth/mcp/register` are not valid for the OAuth 2.1 provider, so a
   * missing marker forces a fresh registration on the next sign-in.
   */
  client_registry?: 'oauth2'
  /**
   * The audience the grant is bound to. sync.nitorel.com accepts only tokens for
   * NITOREL_MCP_RESOURCE; grants made before the binding have none and keep refreshing
   * without it until the account is connected again.
   */
  resource?: string
}

export type NitorelAccount =
  | { signedIn: false }
  | { signedIn: true; email: string; name: string; picture?: string }

export type SyncRequest = {
  method: 'GET' | 'PUT' | 'DELETE'
  /** `files` lists the vault; `file` reads/writes one Markdown file under `Surf/`. */
  endpoint: 'files' | 'file'
  path?: string
  cursor?: string
  body?: string
  ifMatch?: string
  ifNoneMatch?: '*'
}

export type SyncResponse = { status: number; etag: string | null; body: string }

let cached: Credentials | null | undefined
let signInWindow: BrowserWindow | null = null

const now = () => Math.floor(Date.now() / 1000)
const b64url = (buf: Buffer) => buf.toString('base64url')
const credsPath = () => path.join(app.getPath('userData'), CREDS_FILE)

async function load(): Promise<Credentials | null> {
  if (cached !== undefined) return cached
  let raw: Buffer
  try {
    raw = await fs.readFile(credsPath())
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    cached = null // never signed in
    return cached
  }
  try {
    const text =
      raw[0] === 0x7b /* '{' plain */ ? raw.toString('utf8') : safeStorage.decryptString(raw)
    cached = JSON.parse(text) as Credentials
  } catch (error) {
    // Unreadable credentials (keyring changed, corrupt file) sign the user out,
    // but the reason is logged instead of looking like a normal signed-out state.
    log.error('stored Nitorel credentials are unreadable; treating as signed out', error)
    cached = null
  }
  return cached
}

async function save(creds: Credentials | null) {
  cached = creds
  const file = credsPath()
  if (!creds) {
    await fs.rm(file, { force: true })
    return
  }
  const json = JSON.stringify(creds)
  const data = safeStorage.isEncryptionAvailable()
    ? safeStorage.encryptString(json)
    : Buffer.from(json, 'utf8')
  const tmp = `${file}.${process.pid}.tmp`
  await fs.writeFile(tmp, data, { mode: 0o600 })
  await fs.rename(tmp, file)
}

async function request(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

function claims(idToken: string | undefined): Record<string, unknown> {
  const payload = idToken?.split('.')[1]
  // A malformed id_token from the auth server is an error, not "no claims".
  return payload ? JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) : {}
}

// Only Google profile-photo HTTPS hosts are accepted; never load arbitrary
// account-supplied URLs in the privileged browser renderer.
function googleProfilePicture(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value) return undefined
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return undefined
    if (!/^lh[0-9]+\.googleusercontent\.com$/i.test(url.hostname)) return undefined
    return url.href
  } catch {
    return undefined
  }
}

class AuthError extends Error {}

async function tokenCall(
  clientId: string,
  form: Record<string, string>,
  prev?: Credentials,
  resource?: string
) {
  const res = await request(OAUTH2_ENDPOINTS.token, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(buildTokenForm(form, resource)).toString()
  })
  const text = await res.text()
  if (!res.ok) {
    if ((res.status === 400 || res.status === 401) && /invalid_(grant|client)/.test(text)) {
      throw new AuthError(text)
    }
    throw new Error(`token ${res.status}`)
  }
  const t = JSON.parse(text) as {
    access_token: string
    refresh_token?: string
    expires_in?: number
    id_token?: string
  }
  const c = claims(t.id_token)
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  const creds: Credentials = {
    client_id: clientId,
    user_id: str(c.sub) || prev?.user_id || '',
    email: str(c.email) || prev?.email || '',
    name: str(c.name) || prev?.name || '',
    picture:
      googleProfilePicture(c.picture) ??
      (c.sub && c.sub !== prev?.user_id ? undefined : googleProfilePicture(prev?.picture)),
    access_token: t.access_token,
    refresh_token: t.refresh_token ?? prev?.refresh_token ?? null,
    expires_at: now() + (t.expires_in ?? 3600),
    client_registry: 'oauth2',
    ...(resource ? { resource } : {})
  }
  if (!creds.user_id) {
    throw new Error(pickLang('Hesap kimliği alınamadı', 'Could not retrieve account ID'))
  }
  return creds
}

async function register(): Promise<string> {
  const payload = JSON.stringify({
    client_name: CLIENT_NAME,
    redirect_uris: [REDIRECT_URI],
    token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    scope: SCOPE
  })
  const res = await request(OAUTH2_ENDPOINTS.register, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: payload
  })
  if (!res.ok) throw new Error(`register ${res.status}`)
  const { client_id } = (await res.json()) as { client_id?: string }
  if (!client_id) throw new Error('register: no client id')
  return client_id
}

const LOOPBACK_TIMEOUT_MS = 10 * 60_000

async function detectExternalOAuthTarget(): Promise<ExternalBrowserTarget | null> {
  let surfIsDefault = false
  try {
    surfIsDefault = app.isDefaultProtocolClient('https') || (await isDefaultBrowser())
  } catch {
    surfIsDefault = false
  }
  return resolveExternalOAuthTarget({ surfIsDefaultBrowser: surfIsDefault })
}

function startLoopbackCallbackServer(
  state: string,
  onCode: (code: string) => void,
  onFatalError: (err: Error) => void
): Promise<{ close: () => void }> {
  const { host, port, pathname } = parseLoopbackEndpoint(REDIRECT_URI)
  return new Promise((resolve, reject) => {
    let closed = false
    const server = http.createServer((req, res) => {
      if (req.method !== 'GET') {
        res.writeHead(405, { ...LOOPBACK_RESPONSE_HEADERS, allow: 'GET' })
        res.end(renderLoopbackCallbackHtml(false))
        return
      }
      if (!req.url || req.url.length > 8192) {
        res.writeHead(414, LOOPBACK_RESPONSE_HEADERS)
        res.end(renderLoopbackCallbackHtml(false))
        return
      }
      const canonicalUrl = new URL(req.url, `http://${host}:${port}`).toString()
      let reqPath = ''
      try {
        reqPath = new URL(canonicalUrl).pathname
      } catch {
        res.writeHead(400, LOOPBACK_RESPONSE_HEADERS)
        res.end(renderLoopbackCallbackHtml(false))
        return
      }
      if (reqPath !== pathname) {
        res.writeHead(404, LOOPBACK_RESPONSE_HEADERS)
        res.end('')
        return
      }
      const parsed = parseCallbackRedirect(canonicalUrl, state, REDIRECT_URI)
      if (!parsed.matched) {
        res.writeHead(404, LOOPBACK_RESPONSE_HEADERS)
        res.end('')
        return
      }
      if (!parsed.ok) {
        res.writeHead(400, LOOPBACK_RESPONSE_HEADERS)
        res.end(renderLoopbackCallbackHtml(false))
        if (
          parsed.error !== 'state mismatch' &&
          parsed.error !== 'issuer mismatch' &&
          parsed.error !== 'unexpected fragment in oauth callback'
        ) {
          onFatalError(new Error(parsed.error))
        }
        return
      }
      res.writeHead(200, LOOPBACK_RESPONSE_HEADERS)
      res.end(renderLoopbackCallbackHtml(true))
      onCode(parsed.code)
    })

    const close = () => {
      if (closed) return
      closed = true
      app.off('will-quit', close)
      try {
        server.closeAllConnections?.()
      } catch {
        // ignore
      }
      try {
        server.close()
      } catch {
        // ignore
      }
    }

    server.once('error', (err) => {
      close()
      reject(err)
    })
    server.listen(port, host, () => {
      app.once('will-quit', close)
      resolve({ close })
    })
  })
}

/**
 * Opens Nitorel OAuth in a Surf window; hands Google sign-in off to a real external
 * browser via a single-use RFC 8252 loopback server (even when Surf is the default browser,
 * by launching an installed standalone browser such as Chromium, Chrome, Firefox or Edge).
 */
async function authorizeInWindow(
  url: string,
  state: string,
  parent?: BrowserWindow
): Promise<string> {
  const externalTarget = await detectExternalOAuthTarget()
  signInWindow?.destroy()
  const horizonSession = session.fromPartition('persist:horizon')
  const win = new BrowserWindow({
    width: 520,
    height: 760,
    parent,
    title: pickLang('Nitorel ile giriş', 'Sign in with Nitorel'),
    autoHideMenuBar: true,
    backgroundColor: '#fbf6ec',
    webPreferences: {
      session: horizonSession,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  signInWindow = win
  attachChromeContextMenu(win.webContents)

  return new Promise((resolve, reject) => {
    let done = false
    let loopback: { close: () => void } | null = null
    let loopbackTimer: ReturnType<typeof setTimeout> | null = null
    let handoffInFlight = false

    const finish = (err: Error | null, code?: string) => {
      if (done) return
      done = true
      if (loopbackTimer) {
        clearTimeout(loopbackTimer)
        loopbackTimer = null
      }
      loopback?.close()
      loopback = null
      if (!win.isDestroyed()) win.destroy()
      if (signInWindow === win) signInWindow = null
      if (!err && parent && !parent.isDestroyed()) {
        if (parent.isMinimized()) parent.restore()
        parent.focus()
      }
      err ? reject(err) : resolve(code!)
    }

    const showLocalHtml = (html: string) => {
      if (done || win.isDestroyed()) return
      void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).catch(() => {})
    }

    const handoffToExternalBrowser = () => {
      if (done || handoffInFlight || !externalTarget) return
      handoffInFlight = true
      const ensureLoopback = loopback
        ? Promise.resolve(loopback)
        : startLoopbackCallbackServer(
            state,
            (code) => finish(null, code),
            (err) => finish(err)
          )
      void ensureLoopback
        .then(async (srv) => {
          if (done) {
            srv.close()
            return
          }
          loopback = srv
          if (!loopbackTimer) {
            loopbackTimer = setTimeout(() => finish(new Error('timeout')), LOOPBACK_TIMEOUT_MS)
          }
          showLocalHtml(renderExternalBrowserWaitingHtml(url, externalTarget.label))
          await launchExternalOAuthTarget(url, externalTarget, (u) => shell.openExternal(u))
        })
        .catch((err) => {
          handoffInFlight = false
          log.warn('external browser OAuth handoff failed, showing fallback', err)
          showLocalHtml(renderGoogleBlockedFallbackHtml(url))
        })
    }

    const catchRedirect = (event: Electron.Event, target: string) => {
      const parsed = parseCallbackRedirect(target, state, REDIRECT_URI)
      if (parsed.matched) {
        event.preventDefault()
        if (!parsed.ok) return finish(new Error(parsed.error))
        finish(null, parsed.code)
        return
      }
      if (isGoogleSignInUrl(target)) {
        if (externalTarget) {
          event.preventDefault()
          handoffToExternalBrowser()
          return
        }
        if (isGoogleRejectedUrl(target)) {
          event.preventDefault()
          showLocalHtml(renderGoogleBlockedFallbackHtml(url))
        }
      }
    }
    win.webContents.on('will-redirect', catchRedirect)
    win.webContents.on('will-navigate', catchRedirect)
    win.webContents.on('will-frame-navigate', (e) => catchRedirect(e as any, e.url))
    win.webContents.on('did-navigate', (_e, navUrl) => {
      if (isGoogleRejectedUrl(navUrl)) {
        if (externalTarget) handoffToExternalBrowser()
        else showLocalHtml(renderGoogleBlockedFallbackHtml(url))
      }
    })
    win.webContents.on('did-navigate-in-page', (_e, navUrl) => {
      if (isGoogleRejectedUrl(navUrl)) {
        if (externalTarget) handoffToExternalBrowser()
        else showLocalHtml(renderGoogleBlockedFallbackHtml(url))
      }
    })
    win.webContents.setWindowOpenHandler(({ url: target }) => {
      let parsed: URL
      try {
        parsed = new URL(target)
      } catch {
        return { action: 'deny' }
      }
      if (isGoogleSignInUrl(target) && externalTarget) {
        handoffToExternalBrowser()
        return { action: 'deny' }
      }
      if (
        parsed.protocol === 'https:' &&
        !parsed.username &&
        !parsed.password &&
        (parsed.origin === 'https://accounts.google.com' ||
          parsed.origin === 'https://auth.nitorel.com' ||
          parsed.origin === 'https://nitorel.com')
      ) {
        return {
          action: 'allow',
          outlivesOpener: false,
          overrideBrowserWindowOptions: {
            webPreferences: {
              sandbox: true,
              contextIsolation: true,
              nodeIntegration: false,
              webSecurity: true
            }
          }
        }
      }
      if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) {
        shell.openExternal(parsed.href).catch((error) => {
          log.error('failed to open external link', parsed.href, error)
        })
      }
      return { action: 'deny' }
    })
    win.on('closed', () => finish(new Error('cancelled')))
    win.loadURL(url).catch((err) => {
      const msg = String(err)
      if (!done && !msg.includes(REDIRECT_URI) && !msg.includes('ERR_ABORTED')) finish(err)
    })
  })
}

const profilePictures = new WeakMap<
  Credentials,
  { at: number; result: Promise<string | undefined> }
>()

function fetchAccountPicture(creds: Credentials) {
  const existing = profilePictures.get(creds)

  if (existing && Date.now() - existing.at < 300_000) {
    return existing.result
  }

  const result = (async () => {
    if (!creds.access_token || creds.expires_at <= now()) {
      return undefined
    }

    try {
      const response = await fetch(`${AUTH_BASE}/api/auth/oauth2/userinfo`, {
        headers: {
          authorization: `Bearer ${creds.access_token}`
        },
        redirect: 'error',
        signal: AbortSignal.timeout(3500)
      })

      if (!response.ok) {
        log.warn('UserInfo status', response.status)
        return undefined
      }

      const profile = await response.json()

      if (profile.sub !== creds.user_id) {
        log.warn('UserInfo subject mismatch')
        return undefined
      }

      const picture = googleProfilePicture(profile.picture)

      log.log('UserInfo picture available:', Boolean(picture))
      return picture
    } catch {
      log.warn('UserInfo profile lookup failed')
      return undefined
    }
  })()

  profilePictures.set(creds, {
    at: Date.now(),
    result
  })

  return result
}

export async function getAccount(): Promise<NitorelAccount> {
  const creds = await load()
  if (!creds || !creds.user_id || !creds.refresh_token) return { signedIn: false }
  const picture = googleProfilePicture(creds.picture) ?? (await fetchAccountPicture(creds))

  if (cached !== creds) {
    return getAccount()
  }

  return {
    signedIn: true,
    email: creds.email,
    name: creds.name,
    picture
  }
}

export async function signIn(parent?: BrowserWindow): Promise<NitorelAccount> {
  const prev = await load()
  const reusable = prev?.client_registry === 'oauth2' ? prev.client_id : ''
  const clientId = reusable || (await register())
  const verifier = b64url(randomBytes(48))
  const challenge = b64url(createHash('sha256').update(verifier).digest())
  const state = b64url(randomBytes(24))
  const authorizeUrl = buildAuthorizeUrl({
    clientId,
    state,
    codeChallenge: challenge,
    redirectUri: REDIRECT_URI,
    scope: SCOPE,
    resource: NITOREL_MCP_RESOURCE
  })

  const code = await authorizeInWindow(authorizeUrl, state, parent)
  const creds = await tokenCall(
    clientId,
    {
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT_URI,
      client_id: clientId,
      code_verifier: verifier
    },
    undefined,
    NITOREL_MCP_RESOURCE
  ).catch(async (err) => {
    // A client the server forgot: register again on the next try.
    if (err instanceof AuthError) await save(prev ? { ...prev, client_id: '' } : null)
    throw err
  })
  await save(creds)
  log.log('signed in')
  return getAccount()
}

async function revokeServerTokens(creds: Credentials | null): Promise<void> {
  if (!creds) return
  const payloads = buildRevokePayloads({
    clientId: creds.client_id,
    refreshToken: creds.refresh_token,
    accessToken: creds.access_token
  })
  for (const payload of payloads) {
    try {
      const form = new URLSearchParams()
      form.set('token', payload.token)
      form.set('token_type_hint', payload.token_type_hint)
      if (payload.client_id) form.set('client_id', payload.client_id)
      await request(OAUTH2_ENDPOINTS.revoke, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: form.toString()
      })
    } catch (error) {
      log.warn('best-effort oauth token revocation failed', error)
    }
  }
}

/** Revokes tokens on auth.nitorel.com (best-effort) and clears local credentials. */
export async function signOut(): Promise<NitorelAccount> {
  const prev = await load()
  await save(
    prev?.client_id
      ? {
          ...prev,
          user_id: '',
          email: '',
          name: '',
          picture: undefined,
          access_token: '',
          refresh_token: null,
          expires_at: 0
        }
      : null
  )
  void revokeServerTokens(prev)
  return { signedIn: false }
}

async function accessToken(force = false): Promise<string | null> {
  const creds = await load()
  if (!creds?.refresh_token || !creds.user_id) return null
  if (!force && creds.access_token && creds.expires_at > now() + 60) return creds.access_token
  try {
    const next = await tokenCall(
      creds.client_id,
      {
        grant_type: 'refresh_token',
        refresh_token: creds.refresh_token,
        client_id: creds.client_id
      },
      creds,
      creds.resource
    )
    await save(next)
    return next.access_token
  } catch (err) {
    if (err instanceof AuthError) {
      log.warn('refresh token rejected, signing out')
      await signOut()
      return null
    }
    throw err
  }
}

export async function syncRequest(req: SyncRequest): Promise<SyncResponse> {
  const url = new URL(`${SYNC_BASE}/api/sync/${req.endpoint === 'files' ? 'files' : 'file'}`)
  const headers: Record<string, string> = {}
  if (req.endpoint === 'files') {
    if (req.method !== 'GET') throw new Error('bad sync request')
    if (req.cursor) url.searchParams.set('cursor', String(req.cursor))
  } else {
    if (!['GET', 'PUT', 'DELETE'].includes(req.method) || !isSurfVaultPath(req.path)) {
      throw new Error('bad sync request')
    }
    url.searchParams.set('path', req.path)
    if (req.method === 'PUT') {
      if (typeof req.body !== 'string' || Buffer.byteLength(req.body) > MAX_FILE_BYTES) {
        throw new Error('bad sync body')
      }
      headers['content-type'] = 'text/markdown; charset=utf-8'
    }
    if (req.ifMatch) headers['if-match'] = String(req.ifMatch)
    if (req.ifNoneMatch === '*') headers['if-none-match'] = '*'
  }

  for (const force of [false, true]) {
    const token = await accessToken(force)
    if (!token) return { status: 401, etag: null, body: '' }
    const res = await request(url.toString(), {
      method: req.method,
      headers: { ...headers, authorization: `Bearer ${token}` },
      body: req.method === 'PUT' ? req.body : undefined
    })
    if (res.status === 401 && !force) continue
    let body = await res.text()
    if (req.endpoint === 'files' && res.ok) {
      // Renderers only learn about the Surf folder, not the rest of the vault.
      const page = JSON.parse(body) as { files?: { path?: unknown }[]; cursor?: unknown }
      body = JSON.stringify({
        files: (page.files ?? []).filter((f) => isSurfVaultPath(f.path)),
        cursor: typeof page.cursor === 'string' ? page.cursor : null
      })
    }
    return { status: res.status, etag: strongEtag(res.headers.get('etag')), body }
  }
  return { status: 401, etag: null, body: '' }
}

/**
 * Writes one web clip to the vault's `Marks/` folder (main process only; renderers never get this
 * path). Never overwrites: `If-None-Match: *`, so an existing file answers 412.
 */
export async function putMarksVaultFile(vaultPath: string, body: string): Promise<number> {
  if (!isMarksVaultPath(vaultPath) || Buffer.byteLength(body) > MAX_FILE_BYTES) {
    throw new Error('bad clip path or size')
  }
  const url = new URL(`${SYNC_BASE}/api/sync/file`)
  url.searchParams.set('path', vaultPath)
  for (const force of [false, true]) {
    const token = await accessToken(force)
    if (!token) return 401
    const res = await request(url.toString(), {
      method: 'PUT',
      headers: {
        'content-type': 'text/markdown; charset=utf-8',
        'if-none-match': '*',
        authorization: `Bearer ${token}`
      },
      body
    })
    if (res.status === 401 && !force) continue
    return res.status
  }
  return 401
}

/**
 * Cloudflare turns an ETag weak (W/"…") when it compresses the answer; sync.nitorel.com wants
 * the strong tag back in If-Match and answers 428 for a weak one.
 */
function strongEtag(etag: string | null): string | null {
  return etag?.replace(/^W\//, '') ?? null
}

// Browser state never enters the Markdown vault or renderer token scope.
export async function surfStateAccountIdentity(): Promise<{ id: string; email: string } | null> {
  const creds = await load()
  return creds?.user_id && creds.refresh_token ? { id: creds.user_id, email: creds.email } : null
}
export async function surfStateRequest(
  expectedUserId: string,
  method: 'GET' | 'PUT',
  body?: string,
  etag?: string
): Promise<SyncResponse> {
  if (method === 'PUT' && (typeof body !== 'string' || Buffer.byteLength(body) > MAX_FILE_BYTES))
    throw Error('Invalid browser state')
  for (const force of [false, true]) {
    if ((await surfStateAccountIdentity())?.id !== expectedUserId) throw Error('Account changed')
    const token = await accessToken(force)
    const current = await load()
    if (!token || !current || current.user_id !== expectedUserId || current.access_token !== token)
      throw Error('Account changed or signed out')
    const headers: Record<string, string> = { authorization: `Bearer ${token}` }
    if (method === 'PUT') {
      headers['content-type'] = 'application/json'
      if (etag) headers['if-match'] = etag
      else headers['if-none-match'] = '*'
    }
    const res = await fetch(`${SYNC_BASE}/api/sync/surf-state`, {
      method,
      headers,
      body: method === 'PUT' ? body : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    })
    if (res.status === 401 && !force) continue
    if ((await surfStateAccountIdentity())?.id !== expectedUserId) throw Error('Account changed')
    // Bound response consumption even if Content-Length is absent.
    if (Number(res.headers.get('content-length')) > MAX_FILE_BYTES)
      throw Error('Response too large')
    const reader = res.body?.getReader()
    const chunks: Uint8Array[] = []
    let total = 0
    if (reader) {
      try {
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          total += value.byteLength
          if (total > MAX_FILE_BYTES) {
            await reader.cancel()
            throw Error('Response too large')
          }
          chunks.push(value)
        }
      } finally {
        reader.releaseLock()
      }
    }
    if ((await surfStateAccountIdentity())?.id !== expectedUserId) throw Error('Account changed')
    return {
      status: res.status,
      etag: strongEtag(res.headers.get('etag')),
      body: Buffer.concat(chunks).toString('utf8')
    }
  }
  return { status: 401, etag: null, body: '' }
}
