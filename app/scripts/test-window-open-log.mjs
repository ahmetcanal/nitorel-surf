import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { windowOpenLogSummary } from '../src/main/guestPopupPolicy.ts'

test('window.open logs keep only the origin, never OAuth parameters', () => {
  const summary = windowOpenLogSummary({
    url: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=x&state=s3cr3t&login_hint=a%40b.com',
    disposition: 'new-window',
    frameName: 'auth',
    features: 'width=500'
  })
  assert.deepEqual(summary, {
    origin: 'https://accounts.google.com',
    disposition: 'new-window',
    named: true,
    hasFeatures: true
  })
  assert.doesNotMatch(JSON.stringify(summary), /state|s3cr3t|login_hint|a%40b/)
  assert.equal(windowOpenLogSummary({ url: 'about:blank' }).origin, 'about:…')
  assert.equal(windowOpenLogSummary({ url: 'data:text/html,secret' }).origin, 'data:…')
  assert.equal(windowOpenLogSummary({ url: 'not a url' }).origin, 'invalid')
  assert.equal(windowOpenLogSummary({}).origin, 'invalid')
})

test('the main window never logs the whole window.open details', () => {
  const main = readFileSync(new URL('../src/main/mainWindow.ts', import.meta.url), 'utf8')
  assert.doesNotMatch(main, /log\.\w+\([^)]*called with details:', details/)
  assert.doesNotMatch(main, /log\.\w+\([\s\S]{0,120}?details\.url,\s*details\.disposition\s*\)/)
  assert.equal((main.match(/windowOpenLogSummary\(details\)/g) ?? []).length, 4)
})
