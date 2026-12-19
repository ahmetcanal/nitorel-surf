import assert from 'node:assert/strict'
import { test } from 'node:test'
import { httpsNavigationDecision, UNSAFE_SECURITY_SWITCHES } from '../src/main/httpsPolicy.ts'

test('HTTP GET navigation upgrades without changing hostname or path', () => {
  assert.deepEqual(httpsNavigationDecision('http://example.com/path?q=1', 'GET'), { redirectURL: 'https://example.com/path?q=1' })
  assert.deepEqual(httpsNavigationDecision('http://example.com:8080/', 'GET'), { redirectURL: 'https://example.com:8080/' })
})

test('loopback HTTP GET navigations (OAuth callbacks and local dev) are exempt from HTTPS upgrade', () => {
  assert.deepEqual(httpsNavigationDecision('http://127.0.0.1:47824/surf-callback?code=abc&state=xyz', 'GET'), {})
  assert.deepEqual(httpsNavigationDecision('http://localhost:3000/', 'GET'), {})
  assert.deepEqual(httpsNavigationDecision('http://[::1]:8080/health', 'GET'), {})
  // Credential-bearing or non-GET loopback HTTP requests remain blocked
  assert.deepEqual(httpsNavigationDecision('http://user:pass@127.0.0.1:47824/surf-callback', 'GET'), { cancel: true })
  assert.deepEqual(httpsNavigationDecision('http://127.0.0.1:47824/surf-callback', 'POST'), { cancel: true })
})

test('non-GET and credential-bearing HTTP requests are blocked', () => {
  for (const method of ['POST', 'PUT', 'DELETE', 'HEAD']) {
    assert.deepEqual(httpsNavigationDecision('http://example.com/', method), { cancel: true })
  }
  assert.deepEqual(httpsNavigationDecision('http://user:pass@example.com/', 'GET'), { cancel: true })
  assert.deepEqual(httpsNavigationDecision('bad url', 'GET'), { cancel: true })
})

test('HTTPS and internal schemes remain subject to the normal policy', () => {
  assert.deepEqual(httpsNavigationDecision('https://example.com/', 'POST'), {})
  assert.deepEqual(httpsNavigationDecision('surf://surf/notebook', 'GET'), {})
  assert.ok(UNSAFE_SECURITY_SWITCHES.includes('ignore-certificate-errors'))
  assert.ok(UNSAFE_SECURITY_SWITCHES.includes('no-sandbox'))
})

test('packaged builds refuse a remote DevTools endpoint', () => {
  // --remote-debugging-port lets any local process drive every tab, read cookies and passwords.
  assert.ok(UNSAFE_SECURITY_SWITCHES.includes('remote-debugging-port'))
  assert.ok(UNSAFE_SECURITY_SWITCHES.includes('remote-debugging-pipe'))
})
