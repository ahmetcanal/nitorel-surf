import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { FEEDCRUMB_READER, isFeedcrumbUrl } from '../src/renderer/Core/stores/feedcrumbIntegration.ts'
const source = path => readFileSync(new URL(path, import.meta.url), 'utf8')
test('Feedcrumb opens its own reader origin', () => {
  assert.equal(FEEDCRUMB_READER, 'https://feedcrumb.secil.studio/reader')
  assert.equal(isFeedcrumbUrl(FEEDCRUMB_READER), true)
  for (const url of ['http://feedcrumb.secil.studio/reader', 'https://feedcrumb.secil.studio.evil.test/reader', 'https://a:b@feedcrumb.secil.studio/reader']) assert.equal(isFeedcrumbUrl(url), false)
})
test('right sidebar retains Feedcrumb sizing and toolbar without local RSS', () => {
  const side = source('../src/renderer/Core/components/Layout/AppSidebar.svelte')
  const nav = source('../src/renderer/Core/components/NavigationBar/NavigationBar.svelte')
  assert.match(side, /isNitorelPage\(\$activeSidebarLocation\) \|\| feedcrumbMode/)
  assert.match(nav, /data-feedcrumb-sidebar/)
  assert.match(nav, /navigateToUrl\(FEEDCRUMB_READER, \{ target: 'sidebar' \}\)/)
  assert.doesNotMatch(side, /SidebarLiveFeeds/)
})
test('full-tab access reuses the canonical live reader and native tab service', () => {
  const side = source('../src/renderer/Core/components/Layout/AppSidebar.svelte')
  assert.match(side, /data-feedcrumb-open-tab/)
  assert.match(side, /openOrCreate\(FEEDCRUMB_READER, \{ active: true, activate: true \}, true\)/)
  assert.match(side, /data-feedcrumb-refresh/)
  assert.match(side, /activeSidebarView\?\.webContents\?\.reload\(\)/)
  assert.doesNotMatch(side, /executeJavaScript|<iframe/)
})
test('local feed scheduler, IPC and source modules are removed', () => {
  assert.doesNotMatch(source('../src/renderer/Core/Core.svelte'), /startFeedRefresh|stores\/liveFeeds/)
  assert.doesNotMatch(source('../src/main/ipcHandlers.ts'), /liveFeedFetch|fetchPublicFeed/)
  assert.doesNotMatch(source('../src/preload/core.ts'), /fetchLiveFeed|liveFeedFetch/)
  assert.doesNotMatch(source('../../packages/services/src/lib/ipc/events.ts'), /LiveFeedFetch|live-feed-fetch/)
  for (const path of ['../src/main/liveFeedFetch.ts','../src/main/liveFeedPolicy.ts','../src/renderer/Core/stores/liveFeeds.ts','../src/renderer/Core/stores/liveFeedsModel.ts','../src/renderer/Core/components/Tabs/SidebarLiveFeeds.svelte']) assert.equal(existsSync(new URL(path, import.meta.url)), false)
})
