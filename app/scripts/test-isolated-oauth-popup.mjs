import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  isolatedPopupWindowOptions,
  isolatedWindowOpenDecision
} from '../src/main/oauthPopupPolicy.ts'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

test('sign-in popups in isolated profiles open as real popups', () => {
  const popups = [
    { url: 'https://accounts.google.com/o/oauth2/v2/auth?x=1', disposition: 'new-window' },
    { url: 'https://appleid.apple.com/auth/authorize', disposition: 'new-window' },
    { url: 'https://example.com/login', disposition: 'new-window', features: 'width=500,height=600' },
    { url: 'https://example.com/login', disposition: 'new-window', frameName: 'auth' },
    { url: 'about:blank', disposition: 'new-window', features: 'popup' }
  ]
  for (const details of popups) assert.equal(isolatedWindowOpenDecision(details), 'popup', details.url)
})

test('ordinary links still become tabs and blank tabs are dropped', () => {
  assert.equal(
    isolatedWindowOpenDecision({ url: 'https://example.com/', disposition: 'foreground-tab' }),
    'tab'
  )
  assert.equal(
    isolatedWindowOpenDecision({ url: 'https://example.com/', disposition: 'new-window' }),
    'tab'
  )
  assert.equal(
    isolatedWindowOpenDecision({
      url: 'https://accounts.google.com/',
      disposition: 'foreground-tab'
    }),
    'tab'
  )
  assert.equal(isolatedWindowOpenDecision({ url: 'about:blank', disposition: 'foreground-tab' }), 'deny')
})

test('isolated popup windows keep the opener session and stay sandboxed', () => {
  const ownSession = { id: 'persist:nitorel-workspace-ws-is' }
  const options = isolatedPopupWindowOptions(ownSession)
  assert.equal(options.webPreferences.session, ownSession)
  assert.equal(options.webPreferences.sandbox, true)
  assert.equal(options.webPreferences.contextIsolation, true)
  assert.equal(options.webPreferences.nodeIntegration, false)
  assert.equal(options.webPreferences.webSecurity, true)
  assert.equal(options.webPreferences.webviewTag, false)
  assert.equal('preload' in options.webPreferences, false)
  assert.equal('partition' in options.webPreferences, false)
})

test('isolated windows route window.open through the popup policy', () => {
  const src = read('../src/main/incognitoWindow.ts')
  const bind = src.slice(src.indexOf('function bindInstanceView'), src.indexOf("const emit = () => pushState(inst)"))
  assert.match(bind, /isolatedPopupResponse\(details, view\.webContents\.session\)/)
  assert.match(bind, /on\('did-create-window', \(child\) => bindIsolatedPopup\(inst, child\)\)/)
  const response = src.slice(src.indexOf('function isolatedPopupResponse'), src.indexOf('function openInInstance'))
  // Internal and malformed URLs are rejected before the popup exception.
  assert.ok(response.indexOf('isBlockedGuestPopup') < response.indexOf("action: 'allow'"))
  assert.match(response, /outlivesOpener: false/)
  const popup = src.slice(src.indexOf('function bindIsolatedPopup'), src.indexOf('function bindInstanceView'))
  assert.match(popup, /contents\.on\('will-navigate', guard\)/)
  assert.match(popup, /contents\.on\('will-redirect', guard\)/)
  assert.match(popup, /isWorkspaceWebUrl\(target\)/)
  assert.match(popup, /isolatedPopupResponse\(details, contents\.session\)/)
})
