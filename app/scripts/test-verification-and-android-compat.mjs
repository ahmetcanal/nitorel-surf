import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  isAdblockExempt,
  isVerificationEndpointUrl
} from '../src/main/adblockAllowlist.ts'
import {
  isOAuthPopupUrl,
  shouldOpenAuthPopupWindow
} from '../src/main/oauthPopupPolicy.ts'
import {
  checkPermission,
  shouldShortCircuit
} from '../src/main/permissionPolicy.ts'

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

test('verification, CAPTCHA, and SSO endpoints are exempt from adblock tampering while ads stay blocked', () => {
  for (const url of [
    'https://challenges.cloudflare.com/turnstile/v0/api.js',
    'https://js.hcaptcha.com/1/api.js',
    'https://newassets.hcaptcha.com/captcha/v1/abc/static/hcaptcha.html',
    'https://www.recaptcha.net/recaptcha/api2/anchor',
    'https://www.google.com/recaptcha/api2/anchor?k=123',
    'https://www.gstatic.com/recaptcha/releases/abc/recaptcha__tr.js',
    'https://example.com/cdn-cgi/challenge-platform/h/b/orchestrate/chl_page/v1',
    'https://client-api.arkoselabs.com/fc/gt2/public_key/123',
    'https://appleid.apple.com/auth/authorize',
    'https://login.microsoftonline.com/common/oauth2/v2.0/authorize'
  ]) {
    assert.equal(isAdblockExempt(url, 'https://shop.example.com/checkout'), true, url)
  }

  assert.equal(isVerificationEndpointUrl('https://www.google.com/search?q=test'), false)
  assert.equal(isVerificationEndpointUrl('https://www.gstatic.com/images/branding/logo.png'), false)
  assert.equal(isAdblockExempt('https://doubleclick.net/ad.js', 'https://shop.example.com/'), false)
})

test('storage-access routes through explicit user consent instead of silently failing closed', () => {
  assert.equal(shouldShortCircuit('storage-access'), null)
  assert.equal(shouldShortCircuit('top-level-storage-access'), null)
  assert.equal(checkPermission('storage-access', 'https://challenges.cloudflare.com', {}, undefined), false)
  assert.equal(
    checkPermission(
      'storage-access',
      'https://challenges.cloudflare.com',
      {},
      { 'https://challenges.cloudflare.com': { 'storage-access': true } }
    ),
    true
  )
})

test('named OAuth and challenge popups preserve window.opener while plain _blank links stay tabs', () => {
  assert.equal(isOAuthPopupUrl('https://challenges.cloudflare.com/cdn-cgi/challenge'), true)
  assert.equal(
    shouldOpenAuthPopupWindow({
      url: 'https://accounts.google.com/o/oauth2/v2/auth',
      disposition: 'foreground-tab',
      frameName: 'google_oauth',
      features: ''
    }),
    true
  )
  assert.equal(
    shouldOpenAuthPopupWindow({
      url: 'https://accounts.google.com/o/oauth2/v2/auth',
      disposition: 'foreground-tab',
      frameName: '',
      features: ''
    }),
    false
  )
  assert.equal(
    shouldOpenAuthPopupWindow({
      url: 'https://accounts.google.com/o/oauth2/v2/auth',
      disposition: 'foreground-tab',
      frameName: '_blank',
      features: ''
    }),
    false
  )
})

test('desktop sessions send Client Hints on subframes and subresources and preserve untouched response headers', () => {
  const mainWin = read('../src/main/mainWindow.ts')
  assert.doesNotMatch(mainWin, /if \(!isMainFrame && !isGoogleAccounts\)/)
  assert.match(mainWin, /bindGuestPopupWindow\(childWindow\)/)

  const incognito = read('../src/main/incognitoWindow.ts')
  assert.doesNotMatch(incognito, /details\.resourceType !== 'mainFrame' && !isGoogleAccountsUrl/)

  const bare = read('../src/main/bareMode.ts')
  assert.match(bare, /withChromiumClientHints\(details\.requestHeaders, details\.url\)/)

  const wrm = read('../src/main/webRequestManager.ts')
  assert.match(wrm, /if \(!modifiedHeaders && !statusLine\) return callback\(\{\}\)/)
  assert.match(wrm, /callback\(modifiedHeaders \? \{ requestHeaders: modifiedHeaders \} : \{\}\)/)
})

test('web page preload isolates subframes and preserves native trusted HTML5 drag-and-drop events', () => {
  const preload = read('../src/preload/webcontents.ts')
  assert.match(preload, /if \(isHandling \|\| !isSurfResourceDrag\(e\)\) return/)
  assert.match(preload, /if \(isDropping \|\| !isSurfResourceDrag\(e\)\) return/)
  assert.match(preload, /const rawAction = form\?\.getAttribute\('action'\)\?\.trim\(\)/)
})

test('Android manifest, permissions, clean mobile User-Agent, and content blocker support camera, audio, and verification', () => {
  const manifest = read('../../android/app/src/main/AndroidManifest.xml')
  assert.match(manifest, /android\.permission\.CAMERA/)
  assert.match(manifest, /android\.permission\.RECORD_AUDIO/)
  assert.match(manifest, /android\.permission\.MODIFY_AUDIO_SETTINGS/)
  assert.match(manifest, /androidx\.core\.content\.FileProvider/)

  const browserTools = read('../../android/app/src/main/java/com/nitorel/surf/BrowserTools.kt')
  assert.match(browserTools, /fun mobileUserAgent\(raw: String\): String/)
  assert.match(browserTools, /replace\("; wv\)", "\)"\)/)

  const blocker = read('../../android/app/src/main/java/com/nitorel/surf/ContentBlocker.kt')
  assert.match(blocker, /"challenges\.cloudflare\.com"/)
  assert.match(blocker, /"hcaptcha\.com"/)
  assert.match(blocker, /"recaptcha\.net"/)
  assert.match(blocker, /\/cdn-cgi\/challenge-platform\//)

  const sitePerms = read('../../android/app/src/main/java/com/nitorel/surf/SitePermissions.kt')
  assert.match(sitePerms, /PermissionRequest\.RESOURCE_VIDEO_CAPTURE/)
  assert.match(sitePerms, /PermissionRequest\.RESOURCE_AUDIO_CAPTURE/)
  assert.match(sitePerms, /MediaStore\.ACTION_IMAGE_CAPTURE/)

  const mainActivity = read('../../android/app/src/main/java/com/nitorel/surf/MainActivity.kt')
  assert.match(mainActivity, /allowContentAccess = true/)
  assert.match(mainActivity, /BrowserTools\.setDesktopMode\(web, tab\.desktop\)/)
  assert.match(mainActivity, /sitePermissions\.onPermissionRequest\(request, tab\.isPrivate\)/)
})
