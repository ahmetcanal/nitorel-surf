import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  LOOPBACK_RESPONSE_HEADERS,
  buildAuthorizeUrl,
  isGoogleRejectedUrl,
  isGoogleSignInUrl,
  isSafeAuthorizeReturnUrl,
  parseLoopbackEndpoint,
  renderExternalBrowserWaitingHtml,
  renderGoogleBlockedFallbackHtml,
  renderLoopbackCallbackHtml
} from '../src/main/nitorelOAuthPolicy.ts'
import {
  findInstalledExternalBrowser,
  launchExternalOAuthTarget,
  resolveExternalOAuthTarget
} from '../src/main/externalOAuthBrowser.ts'

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

test('Google sign-in and rejected URL matchers reject lookalikes and credentials', () => {
  assert.equal(isGoogleSignInUrl('https://accounts.google.com/o/oauth2/v2/auth?client_id=1'), true)
  assert.equal(isGoogleSignInUrl('https://accounts.google.com/v3/signin/rejected?dsh=1'), true)
  assert.equal(isGoogleSignInUrl('http://accounts.google.com/o/oauth2/v2/auth'), false)
  assert.equal(isGoogleSignInUrl('https://accounts.google.com.evil.example/o/oauth2/v2/auth'), false)
  assert.equal(isGoogleSignInUrl('https://user:pass@accounts.google.com/o/oauth2/v2/auth'), false)

  assert.equal(isGoogleRejectedUrl('https://accounts.google.com/v3/signin/rejected?continue=x'), true)
  assert.equal(isGoogleRejectedUrl('https://accounts.google.com/signin/rejected'), true)
  assert.equal(isGoogleRejectedUrl('https://accounts.google.com/o/oauth2/v2/auth'), false)
  assert.equal(isGoogleRejectedUrl('https://evil.example/v3/signin/rejected'), false)
})

test('loopback endpoint validation and response headers enforce strict local-only security', () => {
  assert.deepEqual(parseLoopbackEndpoint('http://127.0.0.1:47824/surf-callback'), {
    host: '127.0.0.1',
    port: 47824,
    pathname: '/surf-callback'
  })
  assert.throws(() => parseLoopbackEndpoint('https://127.0.0.1:47824/surf-callback'))
  assert.throws(() => parseLoopbackEndpoint('http://0.0.0.0:47824/surf-callback'))
  assert.throws(() => parseLoopbackEndpoint('http://localhost:80/surf-callback'))

  assert.equal(LOOPBACK_RESPONSE_HEADERS['cache-control'], 'no-store')
  assert.equal(LOOPBACK_RESPONSE_HEADERS['x-frame-options'], 'DENY')
  assert.match(LOOPBACK_RESPONSE_HEADERS['content-security-policy'], /default-src 'none'/)
})

test('external browser discovery handles both non-default Surf and default Surf on Linux/Win/Mac', async () => {
  assert.deepEqual(resolveExternalOAuthTarget({ surfIsDefaultBrowser: false }), {
    kind: 'default-browser',
    label: 'sistem tarayıcısı'
  })

  const linuxFound = resolveExternalOAuthTarget({
    surfIsDefaultBrowser: true,
    platform: 'linux',
    env: { PATH: '/usr/bin:/bin' },
    isExecutable: (p) => p === '/usr/bin/chromium'
  })
  assert.deepEqual(linuxFound, {
    kind: 'standalone-browser',
    label: 'Chromium',
    command: '/usr/bin/chromium',
    argsPrefix: []
  })

  const winFound = findInstalledExternalBrowser({
    platform: 'win32',
    env: { PROGRAMFILES: 'C:\\Program Files' },
    exists: (p) => p.endsWith('msedge.exe')
  })
  assert.equal(winFound?.name, 'Microsoft Edge')

  const macFound = findInstalledExternalBrowser({
    platform: 'darwin',
    exists: (p) => p === '/Applications/Firefox.app'
  })
  assert.deepEqual(macFound, {
    name: 'Firefox',
    command: '/usr/bin/open',
    argsPrefix: ['-a', 'Firefox']
  })

  const noneFound = resolveExternalOAuthTarget({
    surfIsDefaultBrowser: true,
    platform: 'linux',
    env: { PATH: '/usr/bin' },
    isExecutable: () => false
  })
  assert.equal(noneFound, null)

  await assert.rejects(() =>
    launchExternalOAuthTarget(
      'https://evil.example/api/auth/oauth2/authorize',
      { kind: 'default-browser', label: 'sistem tarayıcısı' },
      async () => {}
    )
  )
})

test('auth HTML pages only embed validated authorize URLs and escape labels', () => {
  const validAuthUrl = buildAuthorizeUrl({
    clientId: 'client-123',
    state: 'state-xyz',
    codeChallenge: 'challenge-abc'
  })
  assert.equal(isSafeAuthorizeReturnUrl(validAuthUrl), true)
  assert.equal(isSafeAuthorizeReturnUrl('https://evil.example/api/auth/oauth2/authorize'), false)
  assert.equal(isSafeAuthorizeReturnUrl('javascript:alert(1)'), false)

  const waiting = renderExternalBrowserWaitingHtml(validAuthUrl, 'Chromium <test>')
  assert.match(waiting, /Chromium &lt;test&gt;/)
  assert.match(waiting, /E-posta ile 6 haneli kodla devam et/)
  assert.equal(waiting.toLowerCase().includes('<script'), false)

  const callbackOk = renderLoopbackCallbackHtml(true)
  assert.match(callbackOk, /Nitorel Surf hesabına bağlandı/)

  const blocked = renderGoogleBlockedFallbackHtml(validAuthUrl)
  assert.match(blocked, /E-posta ile kod gönder/)
  assert.match(blocked, /&amp;state=state-xyz/)

  const unsafeBlocked = renderGoogleBlockedFallbackHtml('https://evil.example/phish?x="><script>')
  assert.doesNotMatch(unsafeBlocked, /evil\.example/)
  assert.equal(unsafeBlocked.toLowerCase().includes('<script'), false)
})

test('Surf OAuth uses RFC 8252 loopback handoff without Firefox UA spoofing', () => {
  const accountSrc = read('../src/main/nitorelAccount.ts')
  assert.match(accountSrc, /startLoopbackCallbackServer/)
  assert.match(accountSrc, /resolveExternalOAuthTarget/)
  assert.match(accountSrc, /launchExternalOAuthTarget/)
  assert.match(accountSrc, /isGoogleSignInUrl/)
  assert.doesNotMatch(accountSrc, /buildGoogleSignInUserAgent|registerGoogleSignInPreload/)

  const mainWinSrc = read('../src/main/mainWindow.ts')
  assert.doesNotMatch(mainWinSrc, /stripClientHintHeaders|buildGoogleSignInUserAgent|registerGoogleSignInPreload/)

  const indexSrc = read('../src/main/index.ts')
  assert.match(indexSrc, /app\.userAgentFallback\s*=\s*normalizeElectronUserAgent\(/)

  const buttonSrc = read('../src/renderer/Core/nitorel/NitorelAccountButton.svelte')
  assert.match(buttonSrc, /data-error=\{sync\.lastError/)
  assert.match(buttonSrc, /Giriş yapılamadı:/)
})
