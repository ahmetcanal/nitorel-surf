import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  LOOPBACK_RESPONSE_HEADERS,
  NITOREL_SURF_REDIRECT_URI,
  buildAuthorizeUrl,
  isGoogleRejectedUrl,
  isGoogleSignInUrl,
  isSafeAuthorizeReturnUrl,
  parseLoopbackEndpoint,
  renderExternalBrowserWaitingHtml,
  renderGoogleBlockedFallbackHtml,
  renderLoopbackCallbackHtml
} from '../src/main/nitorelOAuthPolicy.ts'

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

test('parseLoopbackEndpoint strictly allows explicit 127.0.0.1 loopback ports', () => {
  assert.deepEqual(parseLoopbackEndpoint(NITOREL_SURF_REDIRECT_URI), {
    host: '127.0.0.1',
    port: 47824,
    pathname: '/surf-callback'
  })
  for (const bad of [
    'http://0.0.0.0:47824/surf-callback',
    'http://localhost:47824/surf-callback',
    'https://127.0.0.1:47824/surf-callback',
    'http://127.0.0.1/surf-callback',
    'http://127.0.0.1:80/surf-callback',
    'http://example.com:47824/surf-callback'
  ]) {
    assert.throws(() => parseLoopbackEndpoint(bad), bad)
  }
})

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

test('external browser waiting and fallback pages only embed validated authorize URLs', () => {
  const validAuthUrl = buildAuthorizeUrl({
    clientId: 'client-123',
    state: 'state-xyz',
    codeChallenge: 'challenge-abc'
  })
  assert.equal(isSafeAuthorizeReturnUrl(validAuthUrl), true)
  assert.equal(isSafeAuthorizeReturnUrl('https://evil.example/api/auth/oauth2/authorize'), false)
  assert.equal(isSafeAuthorizeReturnUrl('javascript:alert(1)'), false)
  assert.equal(isSafeAuthorizeReturnUrl('https://user@auth.nitorel.com/api/auth/oauth2/authorize'), false)

  const waiting = renderExternalBrowserWaitingHtml(validAuthUrl)
  assert.match(waiting, /Google girişi tarayıcınızda açıldı/)
  assert.match(waiting, /href="https:\/\/auth\.nitorel\.com\/api\/auth\/oauth2\/authorize\?/)
  assert.match(waiting, /&amp;state=state-xyz/)

  // Untrusted URLs are never rendered as links
  const unsafeWaiting = renderExternalBrowserWaitingHtml('https://evil.example/phish?x="><script>')
  assert.doesNotMatch(unsafeWaiting, /evil\.example/)
  assert.equal(unsafeWaiting.toLowerCase().includes('<script'), false)

  const blocked = renderGoogleBlockedFallbackHtml(validAuthUrl)
  assert.match(blocked, /E-posta ile kod gönder/)
  assert.match(blocked, /href="https:\/\/auth\.nitorel\.com\/api\/auth\/oauth2\/authorize\?/)

  assert.match(renderLoopbackCallbackHtml(true), /Nitorel Surf hesabınız bağlandı/)
  assert.match(renderLoopbackCallbackHtml(false), /Giriş işlemi tamamlanamadı/)
  assert.equal(LOOPBACK_RESPONSE_HEADERS['x-frame-options'], 'DENY')
  assert.equal(LOOPBACK_RESPONSE_HEADERS['cache-control'], 'no-store')
  assert.match(LOOPBACK_RESPONSE_HEADERS['content-security-policy'], /default-src 'none'/)
})

test('main process wires loopback Google handoff, clean fallback UA, and visible sign-in error state', () => {
  const accountSrc = read('../src/main/nitorelAccount.ts')
  assert.match(accountSrc, /startLoopbackCallbackServer/)
  assert.match(accountSrc, /server\.listen\(port,\s*host/)
  assert.match(accountSrc, /isGoogleSignInUrl/)
  assert.match(accountSrc, /isGoogleRejectedUrl/)
  assert.match(accountSrc, /shell\.openExternal\(url\)/)

  const indexSrc = read('../src/main/index.ts')
  assert.match(indexSrc, /app\.userAgentFallback\s*=\s*normalizeElectronUserAgent\(/)

  const buttonSrc = read('../src/renderer/Core/nitorel/NitorelAccountButton.svelte')
  assert.match(buttonSrc, /data-error=\{sync\.lastError/)
  assert.match(buttonSrc, /Giriş yapılamadı:/)
})
