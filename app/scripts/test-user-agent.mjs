import assert from 'node:assert/strict'
import { test } from 'node:test'

process.versions.chrome ??= '146.0.7680.65'
const { isGoogleAccountsUrl, normalizeElectronUserAgent } = await import('../src/main/userAgent.ts')
const chrome = process.versions.chrome
const major = chrome.split('.')[0]
const base = (app) =>
  `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) ${app} Chrome/${chrome} Electron/42.3.0 Safari/537.36`
const expected = `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`

test('app and Electron tokens are removed, whatever the app name', () => {
  for (const app of ['NitorelSurf/0.0.1', 'Nitorel Surf/0.0.1', 'Surf/1.4.7', 'desktop/0.0.1']) {
    assert.equal(normalizeElectronUserAgent(base(app), false), expected, app)
    assert.equal(normalizeElectronUserAgent(base(app), true), expected, app)
  }
  const winBase = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Nitorel Surf/0.2.0 Chrome/${chrome} Electron/42.11.16 Safari/537.36`
  const winExpected = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`
  assert.equal(normalizeElectronUserAgent(winBase, false), winExpected)
  assert.equal(normalizeElectronUserAgent(winBase, true), winExpected)
})

test('isGoogleAccountsUrl strictly matches https accounts.google.com without credentials', () => {
  assert.equal(isGoogleAccountsUrl('https://accounts.google.com/v3/signin/identifier'), true)
  assert.equal(isGoogleAccountsUrl('http://accounts.google.com/v3/signin/identifier'), false)
  assert.equal(isGoogleAccountsUrl('https://accounts.google.com.evil.example/'), false)
  assert.equal(isGoogleAccountsUrl('https://user:pass@accounts.google.com/'), false)
})

const { readdirSync, readFileSync } = await import('node:fs')
const {
  chromiumBrands,
  chromiumClientHintHeaders,
  clientHintPlatform,
  sendsClientHints,
  withChromiumClientHints
} = await import('../src/main/userAgent.ts')
const mainDir = new URL('../src/main/', import.meta.url)
const readMain = (file) => readFileSync(new URL(file, mainDir), 'utf8')

test('GREASE brand follows Chromium for each major version', () => {
  // Known Chrome values: 120 -> "Not_A Brand";v="8", 124 -> "Not-A.Brand";v="99".
  assert.deepEqual(chromiumBrands('120.0.6099.71')[0], { brand: 'Not_A Brand', version: '8' })
  assert.deepEqual(chromiumBrands('124.0.6367.60')[0], { brand: 'Not-A.Brand', version: '99' })
  // Electron 42 / Chromium 148 navigator.userAgentData.brands, read in a live window.
  assert.deepEqual(chromiumBrands('148.0.7778.280'), [
    { brand: 'Not/A)Brand', version: '99' },
    { brand: 'Chromium', version: '148' }
  ])
  assert.equal(chromiumBrands('149.0.1')[0].brand, 'Chromium', 'odd majors list Chromium first')
  assert.deepEqual(chromiumBrands(''), [])
})

test('Client Hints headers match navigator.userAgentData and never claim Google Chrome', () => {
  assert.deepEqual(chromiumClientHintHeaders('148.0.7778.280', 'linux'), {
    'Sec-CH-UA': '"Not/A)Brand";v="99", "Chromium";v="148"',
    'Sec-CH-UA-Mobile': '?0',
    'Sec-CH-UA-Platform': '"Linux"'
  })
  assert.equal(chromiumClientHintHeaders('148.0.1', 'win32')['Sec-CH-UA-Platform'], '"Windows"')
  assert.equal(clientHintPlatform('darwin'), 'macOS')
  assert.deepEqual(chromiumClientHintHeaders('148.0.1', 'aix'), {})
})

test('withChromiumClientHints replaces every Sec-CH-UA header on secure requests only', () => {
  const headers = {
    'sec-ch-ua': '"Chromium";v="148", "Google Chrome";v="148", "Not-A.Brand";v="99"',
    'Sec-CH-UA-Full-Version-List': '"Google Chrome";v="148.0.0.0"',
    Accept: 'text/html'
  }
  const secure = withChromiumClientHints(headers, 'https://accounts.google.com/', '148.0.1', 'linux')
  assert.deepEqual(secure, {
    Accept: 'text/html',
    'Sec-CH-UA': '"Not/A)Brand";v="99", "Chromium";v="148"',
    'Sec-CH-UA-Mobile': '?0',
    'Sec-CH-UA-Platform': '"Linux"'
  })
  assert.deepEqual(withChromiumClientHints(headers, 'http://example.com/', '148.0.1', 'linux'), {
    Accept: 'text/html'
  })
  assert.equal(sendsClientHints('http://localhost:3000/'), true)
  assert.equal(sendsClientHints('not a url'), false)
})

test('no main-process code sends a brand the page cannot see', () => {
  const files = readdirSync(mainDir, { recursive: true }).filter(
    (file) => String(file).endsWith('.ts') && !String(file).includes('vendor')
  )
  for (const file of files) {
    assert.doesNotMatch(readMain(String(file)), /"Google Chrome";v=/, String(file))
  }
})

test('main, isolated and private sessions all send the aligned Client Hints', () => {
  const main = readMain('mainWindow.ts')
  assert.match(main, /webviewSession\.setUserAgent\(webviewSessionUserAgent\)/)
  assert.match(main, /withChromiumClientHints\(\s*requestHeaders\s*,\s*url\s*,?\s*\)/)
  assert.doesNotMatch(main, /applyChromeClientHintsForGoogle/)
  const incognito = readMain('incognitoWindow.ts')
  assert.match(incognito, /addBeforeSendHeaders\(\s*incSession,/)
  assert.match(incognito, /withChromiumClientHints\(\s*details\.requestHeaders\s*,\s*details\.url\s*,?\s*\)/)
  assert.match(incognito, /removeClientHintsHook\(\)/)
})
