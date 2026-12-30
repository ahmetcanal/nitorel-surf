import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { compactNavigationHistory } from '../../packages/services/src/lib/views/navigationRestore.ts'
import { selectLruTabsToSleep } from '../../packages/services/src/lib/tabs/tabLifecycle.ts'
import { runBeforeRequestPolicyFast, runBeforeRequestPolicy } from '../src/main/requestPolicy.ts'
import { chromiumClientHintHeaders, sendsClientHints, withChromiumClientHints } from '../src/main/userAgent.ts'

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

test('compactNavigationHistory strips giant pageState blobs and caps history around active index', () => {
  const giantBlob = 'A'.repeat(200_000)
  const raw = Array.from({ length: 80 }, (_, i) => ({
    url: `https://example.test/page-${i}`,
    title: `Page ${i}`,
    pageState: giantBlob
  }))

  const compacted = compactNavigationHistory(raw, 65, 50)
  assert.equal(compacted.entries.length, 50)
  assert.equal(compacted.entries[compacted.index].url, 'https://example.test/page-65')
  assert.equal(compacted.entries[compacted.index].title, 'Page 65')
  assert.equal('pageState' in compacted.entries[0], false)
  assert.ok(JSON.stringify(compacted).length < 5_000)

  // Active index near the start is preserved inside the capped window
  const early = compactNavigationHistory(raw, 5, 50)
  assert.equal(early.entries.length, 50)
  assert.equal(early.entries[early.index].url, 'https://example.test/page-5')

  // Empty/invalid input returns clean empty snapshot
  assert.deepEqual(compactNavigationHistory([], 0), { entries: [], index: -1 })
  assert.deepEqual(compactNavigationHistory(undefined, -1), { entries: [], index: -1 })
})

test('runBeforeRequestPolicyFast resolves synchronous handlers synchronously without async hops', async () => {
  let completedSync = false
  let decision = null
  runBeforeRequestPolicyFast(
    { url: 'https://example.test/app.js' },
    [
      (_d, reply) => reply({}),
      (_d, reply) => reply({})
    ],
    (res) => {
      completedSync = true
      decision = res
    }
  )
  assert.equal(completedSync, true)
  assert.deepEqual(decision, {})

  // Deny beats earlier redirect synchronously
  let deniedDecision = null
  runBeforeRequestPolicyFast(
    { url: 'https://tracker.test/pixel.gif' },
    [
      (_d, reply) => reply({ redirectURL: 'https://clean.test/' }),
      (_d, reply) => reply({ cancel: true })
    ],
    (res) => {
      deniedDecision = res
    }
  )
  assert.deepEqual(deniedDecision, { cancel: true })

  // Mixed sync + async handlers still compose correctly and fail closed on timeout
  const asyncResult = await runBeforeRequestPolicy(
    { url: 'https://example.test/' },
    [
      (_d, reply) => reply({ redirectURL: 'https://https.example.test/' }),
      (_d, reply) => setTimeout(() => reply({}), 5)
    ],
    200
  )
  assert.deepEqual(asyncResult, { redirectURL: 'https://https.example.test/' })
})

test('client hints fast path and caching preserve secure-origin semantics', () => {
  assert.equal(sendsClientHints('https://example.com/a'), true)
  assert.equal(sendsClientHints('wss://socket.example.com/ws'), true)
  assert.equal(sendsClientHints('http://localhost:3000/test'), true)
  assert.equal(sendsClientHints('http://example.com/insecure'), false)
  assert.equal(sendsClientHints('https://bad url'), false)

  const h1 = chromiumClientHintHeaders('148.0.0.0', 'linux')
  const h2 = chromiumClientHintHeaders('148.0.0.0', 'linux')
  assert.strictEqual(h1, h2)

  const merged = withChromiumClientHints({ Accept: '*/*', 'sec-ch-ua': 'stale' }, 'https://example.com', '148.0.0.0', 'linux')
  assert.equal(merged.Accept, '*/*')
  assert.equal(merged['Sec-CH-UA-Platform'], '"Linux"')
})

test('runtime stutter regression invariants hold across renderer, preload, and main', () => {
  const wcvComp = read('../src/renderer/Core/components/WebContentsView.svelte')
  const svcViewMgr = read('../../packages/services/src/lib/views/viewManager.svelte.ts')
  const mainViewMgr = read('../src/main/viewManager.ts')
  const webPreload = read('../src/preload/webcontents.ts')
  const autofill = read('../src/preload/helpers/passwordAutofill.ts')
  const adblocker = read('../src/main/adblocker.ts')

  // No 200ms artificial sleep on tab/split mount
  assert.doesNotMatch(wcvComp, /await\s+wait\(\s*200\s*\)/)

  // Normal tab switches must not trigger a second activation cycle or HIDE_ALL focus bounce
  assert.match(svcViewMgr, /prev\.length === 0 && next\.length === 0/)
  assert.match(svcViewMgr, /hideOthers:\s*true/)
  assert.match(mainViewMgr, /opts\?\.hideOthers/)
  assert.match(mainViewMgr, /compactNavigationHistory/)

  // memory_saver skips blocking GPU capturePage readback before hiding views
  assert.match(svcViewMgr, /emitEvent && this\.config\.settingsValue\.memory_saver !== true/)

  // Preload does not double-send via legacy sendToHost and skips plain typing keydowns
  assert.doesNotMatch(webPreload, /ipcRenderer\.sendToHost/)
  assert.match(webPreload, /isShortcutCandidate/)

  // Password autofill fast-checks for filled password fields before layout reflow queries
  assert.match(autofill, /hasFilledPassword/)

  // Adblocker memoizes allowlist sanitization instead of re-sanitizing on every HTTP request
  assert.match(adblocker, /getCachedAllowlistHosts/)

  // Preload stays lean (no @deta/utils/formatting unified/parse5 barrel) and esbuild minifies chunks
  assert.doesNotMatch(webPreload, /from ['"]@deta\/utils\/formatting['"]/)
  assert.match(read('../plugins/merge-chunks.ts'), /minify:\s*true/)

  // Lazy background tabs + bookmark folder bulk open
  const browserSvc = read('../../packages/services/src/lib/browser/browser.svelte.ts')
  const bookmarksBar = read('../src/renderer/Core/components/NavigationBar/BookmarksBar.svelte')
  assert.match(browserSvc, /shouldMountNewTab\(/)
  assert.match(bookmarksBar, /target:\s*'background_tab'/)

  // Legacy SQLite compaction + LRU live-tab budget
  const tabsSvc = read('../../packages/services/src/lib/tabs/tabs.svelte.ts')
  assert.match(tabsSvc, /scheduleLegacyTabCompaction/)
  assert.match(tabsSvc, /selectLruTabsToSleep/)

  // Core UI GPU layer hygiene, selection reflow avoidance, and hover IPC dedup
  const coreSvelte = read('../src/renderer/Core/Core.svelte')
  const selCap = read('../src/preload/helpers/selectionCapture.ts')
  assert.match(coreSvelte, /contain:\s*layout paint style/)
  assert.doesNotMatch(selCap, /document\.body\?\.innerText/)
  assert.match(mainViewMgr, /lastTargetUrl/)
  for (const rel of [
    '../src/renderer/Core/components/Tabs/TabItem/BaseTabItem.svelte',
    '../src/renderer/Core/components/Tabs/TabItem/TabItem.svelte',
    '../src/renderer/Core/components/Tabs/VerticalTabItem.svelte',
    '../src/renderer/Core/components/Tabs/TabItem.svelte',
    '../src/renderer/Core/components/Tabs/VerticalBaseTabItem.svelte'
  ]) {
    assert.doesNotMatch(read(rel), /will-change:\s*(width|height)/)
  }
})

test('selectLruTabsToSleep caps live unpinned tabs oldest-first while honoring protections', () => {
  const baseProt = {
    pinned: false,
    mounted: true,
    externalPage: true,
    protectedView: false,
    loading: false,
    mediaReported: false,
    formActivityObserved: false,
    mediaActivityObserved: false,
    pendingDownload: false,
    pendingAIWork: false
  }
  const candidates = [
    { id: 'active', activity: { state: 'selected', idleMs: 0 }, protection: { ...baseProt, protectedView: true } },
    { id: 'pinned-1', activity: { state: 'background', idleMs: 900_000 }, protection: { ...baseProt, pinned: true } },
    { id: 'recent', activity: { state: 'background', idleMs: 30_000 }, protection: baseProt },
    { id: 'form', activity: { state: 'background', idleMs: 500_000 }, protection: { ...baseProt, formActivityObserved: true } },
    { id: 'old-a', activity: { state: 'background', idleMs: 600_000 }, protection: baseProt },
    { id: 'old-b', activity: { state: 'background', idleMs: 400_000 }, protection: baseProt },
    { id: 'old-c', activity: { state: 'background', idleMs: 300_000 }, protection: baseProt },
    { id: 'old-d', activity: { state: 'background', idleMs: 200_000 }, protection: baseProt }
  ]

  // 7 live unpinned tabs (active, recent, form, old-a..d) vs budget 5 -> sleep 2 oldest eligible
  const toSleep = selectLruTabsToSleep(candidates, 5, 120_000)
  assert.deepEqual(toSleep, ['old-a', 'old-b'])
})
