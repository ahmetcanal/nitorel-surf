import { test } from 'node:test'
import assert from 'node:assert/strict'
import { feedcrumbLogoUrl, readFeedcrumbUnreadCount } from '../src/renderer/Core/stores/feedcrumbIntegration.ts'
const reader = 'https://feedcrumb.secil.studio/reader'
test('brand uses the published first-party mark with hourly cache refresh', () => {
  const a = new URL(feedcrumbLogoUrl(0))
  assert.equal(a.origin, 'https://feedcrumb.secil.studio')
  assert.equal(a.pathname, '/feedcrumb-mark.png')
  assert.equal(feedcrumbLogoUrl(0), feedcrumbLogoUrl(3599999))
  assert.notEqual(feedcrumbLogoUrl(0), feedcrumbLogoUrl(3600000))
})
test('reads the published global reader count and zero state', () => {
  assert.equal(readFeedcrumbUnreadCount(reader, '(760) Feedcrumb'), 760)
  assert.equal(readFeedcrumbUnreadCount(reader + '?view=unread', '(1000) Feedcrumb'), 1000)
  assert.equal(readFeedcrumbUnreadCount(reader, 'Feedcrumb'), 0)
})
test('other origins and routes cannot supply badge data', () => {
  for (const url of ['https://feedcrumb.secil.studio.evil.test/reader', 'https://feedcrumb.secil.studio/settings', 'https://feedcrumb.secil.studio/login', 'http://feedcrumb.secil.studio/reader', 'https://a:b@feedcrumb.secil.studio/reader', null]) {
    assert.equal(readFeedcrumbUnreadCount(url, '(760) Feedcrumb'), null)
  }
})
test('rejects malformed or ambiguous titles', () => {
  for (const title of ['760', '(760) Other', '(1.5) Feedcrumb', '(-1) Feedcrumb', '(99999999999999999) Feedcrumb', '', null]) {
    assert.equal(readFeedcrumbUnreadCount(reader, title), null)
  }
})
