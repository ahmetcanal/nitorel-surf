import assert from 'node:assert/strict'
import { test } from 'node:test'

process.versions.chrome ??= '146.0.7680.65'
const { normalizeElectronUserAgent } = await import('../src/main/userAgent.ts')
const chrome = process.versions.chrome
const major = chrome.split('.')[0]
const base = (app) =>
  `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) ${app} Chrome/${chrome} Electron/42.3.0 Safari/537.36`
const expected = `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`

test('app and Electron tokens are removed, whatever the app name', () => {
  for (const app of ['NitorelSurf/0.0.1', 'Nitorel Surf/0.0.1', 'Surf/1.4.7', 'desktop/0.0.1']) {
    assert.equal(normalizeElectronUserAgent(base(app), false), expected, app)
  }
})

test('Google sign-in receives the exact same clean Chrome UA without custom app tokens', () => {
  assert.equal(normalizeElectronUserAgent(base('Nitorel Surf/0.0.1'), true), expected)
  const winBase = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Nitorel Surf/0.2.0 Chrome/${chrome} Electron/42.11.16 Safari/537.36`
  const winExpected = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`
  assert.equal(normalizeElectronUserAgent(winBase, false), winExpected)
  assert.equal(normalizeElectronUserAgent(winBase, true), winExpected)
})
