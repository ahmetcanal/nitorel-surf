import assert from 'node:assert/strict'
import { test } from 'node:test'

process.versions.chrome ??= '146.0.7680.65'
const {
  buildGoogleSignInUserAgent,
  isGoogleAccountsUrl,
  normalizeElectronUserAgent,
  stripClientHintHeaders
} = await import('../src/main/userAgent.ts')
const chrome = process.versions.chrome
const major = chrome.split('.')[0]
const base = (app) =>
  `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) ${app} Chrome/${chrome} Electron/42.3.0 Safari/537.36`
const expected = `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`

test('app and Electron tokens are removed, whatever the app name', () => {
  for (const app of ['NitorelSurf/0.0.1', 'Nitorel Surf/0.0.1', 'Surf/1.4.7', 'desktop/0.0.1']) {
    assert.equal(normalizeElectronUserAgent(base(app), false), expected, app)
  }
  const winBase = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Nitorel Surf/0.2.0 Chrome/${chrome} Electron/42.11.16 Safari/537.36`
  const winExpected = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`
  assert.equal(normalizeElectronUserAgent(winBase, false), winExpected)
})

test('Google sign-in uses a desktop Firefox UA matching the platform and strips Sec-CH-UA headers', () => {
  const winFx = buildGoogleSignInUserAgent('win32', Date.UTC(2026, 11, 17))
  assert.match(winFx, /^Mozilla\/5\.0 \(Windows NT 10\.0; Win64; x64; rv:\d+\.0\) Gecko\/20100101 Firefox\/\d+\.0$/)
  assert.equal(normalizeElectronUserAgent(base('Nitorel Surf/0.2.0'), true, 'win32', Date.UTC(2026, 11, 17)), winFx)

  const linuxFx = buildGoogleSignInUserAgent('linux', Date.UTC(2026, 11, 17))
  assert.match(linuxFx, /^Mozilla\/5\.0 \(X11; Linux x86_64; rv:\d+\.0\) Gecko\/20100101 Firefox\/\d+\.0$/)

  const stripped = stripClientHintHeaders({
    'User-Agent': 'Chrome',
    'Sec-CH-UA': '"Chromium";v="148"',
    'sec-ch-ua-platform': '"Windows"',
    'Sec-CH-UA-Mobile': '?0',
    Cookie: 'a=1',
    Accept: 'text/html'
  })
  assert.deepEqual(stripped, {
    'User-Agent': 'Chrome',
    Cookie: 'a=1',
    Accept: 'text/html'
  })

  assert.equal(isGoogleAccountsUrl('https://accounts.google.com/v3/signin/identifier'), true)
  assert.equal(isGoogleAccountsUrl('http://accounts.google.com/v3/signin/identifier'), false)
  assert.equal(isGoogleAccountsUrl('https://accounts.google.com.evil.example/'), false)
  assert.equal(isGoogleAccountsUrl('https://user:pass@accounts.google.com/'), false)
})
