import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  crossesPrivilegedViewBoundary,
  extractLaunchUrl,
  isBlockedWebviewSrc,
  isSafeExternalOpenUrl,
  normalizeColorScheme
} from '../src/main/viewNavigationPolicy.ts'

test('external open URLs allow only http, https, and surf schemes', () => {
  assert.equal(isSafeExternalOpenUrl('https://nitorel.com'), true)
  assert.equal(isSafeExternalOpenUrl('http://example.com/path'), true)
  assert.equal(isSafeExternalOpenUrl('surf://surf/notebook'), true)

  assert.equal(isSafeExternalOpenUrl('javascript:alert(1)'), false)
  assert.equal(isSafeExternalOpenUrl('file:///etc/passwd'), false)
  assert.equal(isSafeExternalOpenUrl('data:text/html,<script>alert(1)</script>'), false)
  assert.equal(isSafeExternalOpenUrl('vbscript:msgbox(1)'), false)
  assert.equal(isSafeExternalOpenUrl('--ozone-platform-hint=auto'), false)
  assert.equal(isSafeExternalOpenUrl('/opt/nitorel-surf/nitorel-surf'), false)
  assert.equal(isSafeExternalOpenUrl(''), false)
})

test('extractLaunchUrl skips executable path, flags, and unsafe schemes', () => {
  assert.equal(
    extractLaunchUrl(['/opt/nitorel-surf/nitorel-surf', '--ozone-platform-hint=auto']),
    null
  )
  assert.equal(
    extractLaunchUrl(['/opt/nitorel-surf/nitorel-surf', 'https://nitorel.com', '--flag']),
    'https://nitorel.com'
  )
  assert.equal(
    extractLaunchUrl(['/opt/nitorel-surf/nitorel-surf', 'file:///etc/passwd']),
    null
  )
  assert.equal(
    extractLaunchUrl(['/opt/nitorel-surf/nitorel-surf', 'https://a.example', 'https://b.example']),
    'https://b.example'
  )
})

test('webview src validation blocks file, javascript, data, and malformed URLs', () => {
  assert.equal(isBlockedWebviewSrc(undefined), false)
  assert.equal(isBlockedWebviewSrc(''), false)
  assert.equal(isBlockedWebviewSrc('about:blank'), false)
  assert.equal(isBlockedWebviewSrc('https://nitorel.com'), false)
  assert.equal(isBlockedWebviewSrc('surflet://abc.v2.app.local/'), false)

  assert.equal(isBlockedWebviewSrc('file:///etc/passwd'), true)
  assert.equal(isBlockedWebviewSrc('javascript:alert(1)'), true)
  assert.equal(isBlockedWebviewSrc('data:text/html,<h1>x</h1>'), true)
  assert.equal(isBlockedWebviewSrc('not a url'), true)
})

test('crossesPrivilegedViewBoundary catches surf <-> external transitions', () => {
  const isSurf = (u) => u.startsWith('surf://')
  assert.equal(
    crossesPrivilegedViewBoundary('surf://surf/notebook/1', 'https://evil.example', isSurf),
    true
  )
  assert.equal(
    crossesPrivilegedViewBoundary('https://example.com', 'surf://surf/notebook/1', isSurf),
    true
  )
  assert.equal(
    crossesPrivilegedViewBoundary('surf://surf/notebook/1', 'surf://surf/resource/2', isSurf),
    false
  )
  assert.equal(
    crossesPrivilegedViewBoundary('https://example.com', 'https://nitorel.com', isSurf),
    false
  )
})

test('normalizeColorScheme restricts values to light or dark', () => {
  assert.equal(normalizeColorScheme('dark'), 'dark')
  assert.equal(normalizeColorScheme('light'), 'light')
  assert.equal(normalizeColorScheme("dark'; alert(1);//"), 'light')
  assert.equal(normalizeColorScheme(null), 'light')
})
