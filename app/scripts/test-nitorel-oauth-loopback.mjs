import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  buildAuthorizeUrl,
  isGoogleRejectedUrl,
  isGoogleSignInUrl,
  isSafeAuthorizeReturnUrl,
  renderGoogleBlockedFallbackHtml
} from '../src/main/nitorelOAuthPolicy.ts'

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

test('in-Surf Google rejection fallback only embeds validated authorize URLs', () => {
  const validAuthUrl = buildAuthorizeUrl({
    clientId: 'client-123',
    state: 'state-xyz',
    codeChallenge: 'challenge-abc'
  })
  assert.equal(isSafeAuthorizeReturnUrl(validAuthUrl), true)
  assert.equal(isSafeAuthorizeReturnUrl('https://evil.example/api/auth/oauth2/authorize'), false)
  assert.equal(isSafeAuthorizeReturnUrl('javascript:alert(1)'), false)
  assert.equal(
    isSafeAuthorizeReturnUrl('https://user@auth.nitorel.com/api/auth/oauth2/authorize'),
    false
  )

  const blocked = renderGoogleBlockedFallbackHtml(validAuthUrl)
  assert.match(blocked, /E-posta ile kod gönder/)
  assert.match(blocked, /href="https:\/\/auth\.nitorel\.com\/api\/auth\/oauth2\/authorize\?/)
  assert.match(blocked, /&amp;state=state-xyz/)

  const unsafeBlocked = renderGoogleBlockedFallbackHtml('https://evil.example/phish?x="><script>')
  assert.doesNotMatch(unsafeBlocked, /evil\.example/)
  assert.equal(unsafeBlocked.toLowerCase().includes('<script'), false)
})

test('OAuth stays strictly inside Surf with Firefox UA + Sec-CH-UA stripping for Google sign-in', () => {
  const accountSrc = read('../src/main/nitorelAccount.ts')
  assert.doesNotMatch(accountSrc, /startLoopbackCallbackServer/)
  assert.doesNotMatch(accountSrc, /shell\.openExternal\(url\)/)
  assert.match(accountSrc, /buildGoogleSignInUserAgent/)
  assert.match(accountSrc, /did-navigate-in-page/)
  assert.match(accountSrc, /isGoogleRejectedUrl/)

  const mainWinSrc = read('../src/main/mainWindow.ts')
  assert.match(mainWinSrc, /stripClientHintHeaders/)
  assert.match(mainWinSrc, /buildGoogleSignInUserAgent/)
  assert.match(mainWinSrc, /attachGoogleSignInUserAgent/)

  const webReqSrc = read('../src/main/webRequestManager.ts')
  assert.match(webReqSrc, /response\.requestHeaders = \{ \.\.\.res\.requestHeaders \}/)

  const indexSrc = read('../src/main/index.ts')
  assert.match(indexSrc, /app\.userAgentFallback\s*=\s*normalizeElectronUserAgent\(/)

  const buttonSrc = read('../src/renderer/Core/nitorel/NitorelAccountButton.svelte')
  assert.match(buttonSrc, /data-error=\{sync\.lastError/)
  assert.match(buttonSrc, /Giriş yapılamadı:/)
})
