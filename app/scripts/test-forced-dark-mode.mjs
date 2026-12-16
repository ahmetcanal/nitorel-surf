import assert from 'node:assert/strict'
import { test } from 'node:test'
import { siteAppearanceOrigin, forcedDarkForUrl, sanitizeForcedDarkOverrides, setForcedDarkOverride } from '../../packages/types/src/siteAppearance.ts'

test('only canonical HTTP(S) origins are eligible', () => {
  assert.equal(siteAppearanceOrigin('https://Example.com:443/a?b=1'), 'https://example.com')
  assert.equal(siteAppearanceOrigin('http://localhost:3000/'), 'http://localhost:3000')
  for (const url of ['file:///etc/passwd', 'surf://surf/notebook', 'surf-internal://Core', 'data:text/plain,x', 'javascript:alert(1)', 'https://a:b@example.com/', null]) {
    assert.equal(siteAppearanceOrigin(url), null)
    assert.equal(forcedDarkForUrl(url, true, {}), false)
  }
})

test('global default and per-origin exceptions are independent', () => {
  const sites = {'https://example.com': false, 'https://other.example': true}
  assert.equal(forcedDarkForUrl('https://example.com/page', true, sites), false)
  assert.equal(forcedDarkForUrl('https://other.example/page', false, sites), true)
  assert.equal(forcedDarkForUrl('https://sub.example.com/page', true, sites), true)
  assert.equal(forcedDarkForUrl('https://example.com:444/page', false, sites), false)
  assert.equal(forcedDarkForUrl('http://example.com', true, sites), true)
  assert.equal(forcedDarkForUrl('https://new.example', false, sites), false)
})

test('override reset restores global default and does not mutate input', () => {
  const original = {'https://example.com': false}
  const next = setForcedDarkOverride(original, 'https://example.com/path', null)
  assert.deepEqual(original, {'https://example.com': false})
  assert.deepEqual(next, {})
  assert.equal(forcedDarkForUrl('https://example.com', true, next), true)
  assert.deepEqual(setForcedDarkOverride(next, 'https://example.com', true), {'https://example.com': true})
})

test('persisted overrides reject invalid keys and non-booleans', () => {
  const raw = JSON.parse('{"__proto__":true,"https://example.com/path":true,"https://ok.example":false,"https://bad.example":"true","surf://surf":true}')
  assert.deepEqual(sanitizeForcedDarkOverrides(raw), {'https://ok.example': false})
  assert.deepEqual(sanitizeForcedDarkOverrides(null), {})
  assert.deepEqual(sanitizeForcedDarkOverrides([]), {})
})
