import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  TabAutoOpenTracker,
  isAutomaticOpenSource,
  normalizeExactOpenUrl
} from '../../packages/services/src/lib/tabs/tabOpenDeduplication.ts'
import {
  partitionTabsForWorkspaceView,
  selectNextActiveTabAfterClose
} from '../../packages/services/src/lib/tabs/tabCloseSelectionPolicy.ts'
import {
  buildCollectionSiteKeys,
  isCrossSiteNavigation,
  matchesCollectionSite
} from '../../packages/services/src/lib/views/siteLock.ts'
import {
  assignTabWorkspace,
  createDefaultWorkspacesState,
  getTabWorkspaceId
} from '../src/renderer/Core/stores/workspacesModel.ts'
import { resolveWorkspaceRoute } from '../src/renderer/Core/stores/workspaceRoutingModel.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

async function startLocalPreviewFixture() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const parsedBuild = Number.parseInt(url.searchParams.get('build') ?? '1', 10)
    const safeBuild = Number.isInteger(parsedBuild) && parsedBuild >= 0 ? String(parsedBuild) : '1'
    if (url.pathname === '/launch') {
      res.writeHead(302, { Location: `/preview?build=${safeBuild}` })
      res.end()
      return
    }
    if (url.pathname === '/preview') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('preview-fixture-ok')
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('editor-fixture-ok')
  })

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const baseUrl = `http://127.0.0.1:${address.port}`
  return {
    baseUrl,
    close: () => new Promise((resolve) => server.close(resolve))
  }
}

test('exact URL normalization preserves query and hash while canonicalizing scheme/host/default port', () => {
  assert.equal(
    normalizeExactOpenUrl('HTTPS://Preview.Example.COM:443/app?build=1#panel-a'),
    'https://preview.example.com/app?build=1#panel-a'
  )
  assert.notEqual(
    normalizeExactOpenUrl('https://preview.example.com/app?build=1'),
    normalizeExactOpenUrl('https://preview.example.com/app?build=2')
  )
  assert.notEqual(
    normalizeExactOpenUrl('https://preview.example.com/app#v1'),
    normalizeExactOpenUrl('https://preview.example.com/app#v2')
  )
  assert.equal(normalizeExactOpenUrl('javascript:alert(1)'), null)
})

test('automatic preview dedup handles repeated opens, HTTP 302 redirect chain, rapid triggers, query/hash variants, user duplicates, and separate workspaces', async () => {
  const fixture = await startLocalPreviewFixture()
  try {
    const tracker = new TabAutoOpenTracker()
    const tabs = []
    let nextId = 1

    const createTab = async (url, workspaceId, delayMs = 0) => {
      if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs))
      // Follow a real 302 redirect on our local fixture to simulate preview launch -> runtime URL
      const resp = await fetch(url, { redirect: 'manual' })
      let finalUrl = url
      if (resp.status === 302) {
        const loc = resp.headers.get('location')
        if (loc) finalUrl = new URL(loc, url).toString()
      }
      const tab = { id: `tab-${nextId++}`, url: finalUrl, workspaceId, pinned: false }
      tabs.push(tab)
      return tab
    }

    const requestOpen = async ({ url, workspaceId, source, delayMs = 0 }) => {
      if (isAutomaticOpenSource(source)) {
        const match = tracker.findExisting({ url, workspaceId, source, tabs })
        if (match?.kind === 'existing') {
          return { tab: tabs.find((t) => t.id === match.tabId), deduped: true, matchedBy: match.matchedBy }
        }
        if (match?.kind === 'in-flight') {
          const tab = await match.promise
          return { tab, deduped: true, matchedBy: match.matchedBy }
        }
        const tab = await tracker.trackCreate({ url, workspaceId, source }, () =>
          createTab(url, workspaceId, delayMs)
        )
        return { tab, deduped: false, matchedBy: null }
      }
      const tab = await createTab(url, workspaceId, delayMs)
      return { tab, deduped: false, matchedBy: null }
    }

    const launchUrl = `${fixture.baseUrl}/launch?build=1`
    const finalPreviewUrl = `${fixture.baseUrl}/preview?build=1`

    // 1. Rapid concurrent automatic triggers coalesce into ONE tab ID
    const [r1, r2, r3] = await Promise.all([
      requestOpen({ url: launchUrl, workspaceId: 'ws-general', source: 'guest-window-open', delayMs: 25 }),
      requestOpen({ url: launchUrl, workspaceId: 'ws-general', source: 'guest-window-open', delayMs: 25 }),
      requestOpen({ url: launchUrl, workspaceId: 'ws-general', source: 'site-lock-navigation', delayMs: 25 })
    ])
    assert.equal(tabs.length, 1)
    assert.equal(r1.tab.id, 'tab-1')
    assert.equal(r2.tab.id, 'tab-1')
    assert.equal(r3.tab.id, 'tab-1')
    assert.equal(r1.tab.url, finalPreviewUrl)

    // 2. Repeated automatic trigger on original /launch URL matches redirected tab via redirect-origin
    const r4 = await requestOpen({
      url: launchUrl,
      workspaceId: 'ws-general',
      source: 'guest-window-open'
    })
    assert.equal(r4.deduped, true)
    assert.equal(r4.matchedBy, 'redirect-origin')
    assert.equal(r4.tab.id, 'tab-1')
    assert.equal(tabs.length, 1)

    // 3. Repeated automatic trigger on final redirected URL matches via current-url
    const r5 = await requestOpen({
      url: finalPreviewUrl,
      workspaceId: 'ws-general',
      source: 'guest-window-open'
    })
    assert.equal(r5.deduped, true)
    assert.equal(r5.matchedBy, 'current-url')
    assert.equal(r5.tab.id, 'tab-1')
    assert.equal(tabs.length, 1)

    // 4. Meaningful query/hash differences are NOT merged
    const rQuery2 = await requestOpen({
      url: `${fixture.baseUrl}/preview?build=2`,
      workspaceId: 'ws-general',
      source: 'guest-window-open'
    })
    const rHashA = await requestOpen({
      url: `${fixture.baseUrl}/preview?build=1#route-a`,
      workspaceId: 'ws-general',
      source: 'guest-window-open'
    })
    assert.equal(rQuery2.deduped, false)
    assert.equal(rHashA.deduped, false)
    assert.equal(tabs.length, 3)

    // 5. Intentional user open (context-menu / explicit duplicate) is NEVER merged
    const rIntentional = await requestOpen({
      url: finalPreviewUrl,
      workspaceId: 'ws-general',
      source: 'context-menu'
    })
    assert.equal(rIntentional.deduped, false)
    assert.notEqual(rIntentional.tab.id, 'tab-1')
    assert.equal(tabs.length, 4)

    // 6. Same preview URL in a DIFFERENT workspace creates its own tab (no cross-workspace merge)
    const rOtherWs = await requestOpen({
      url: finalPreviewUrl,
      workspaceId: 'ws-work',
      source: 'guest-window-open'
    })
    assert.equal(rOtherWs.deduped, false)
    assert.equal(rOtherWs.tab.workspaceId, 'ws-work')
    assert.equal(tabs.length, 5)

    // 7. Workspace routing resolves target workspace before dedup lookup
    const routedWs = resolveWorkspaceRoute(
      { enabled: true, rules: [{ host: '127.0.0.1', workspaceId: 'ws-work' }] },
      finalPreviewUrl,
      ['ws-general', 'ws-work']
    )
    assert.equal(routedWs, 'ws-work')
    const rRouted = await requestOpen({
      url: finalPreviewUrl,
      workspaceId: routedWs,
      source: 'guest-window-open'
    })
    assert.equal(rRouted.deduped, true)
    assert.equal(rRouted.tab.id, rOtherWs.tab.id)

    // 8. Manual navigation clears redirect origin so a later /launch opens cleanly
    tabs[0].url = `${fixture.baseUrl}/`
    tracker.forgetTab('tab-1')
    const rAfterManual = await requestOpen({
      url: launchUrl,
      workspaceId: 'ws-general',
      source: 'guest-window-open'
    })
    // Matches the intentional user tab that still holds finalPreviewUrl? No, launchUrl != finalPreviewUrl
    assert.equal(rAfterManual.deduped, false)
    assert.notEqual(rAfterManual.tab.id, 'tab-1')
  } finally {
    await fixture.close()
  }
})

test('open tabs appear before closing, closing removes only target tab, and close selection stays in active workspace without resurrecting archived tabs', () => {
  // Interleaved global tabs across ws-general and ws-work, plus an archived tab in ws-work
  let wsState = createDefaultWorkspacesState()
  wsState = { ...wsState, activeWorkspaceId: 'ws-work' }
  wsState = assignTabWorkspace(wsState, 'tab-g1', 'ws-general')
  wsState = assignTabWorkspace(wsState, 'tab-w1', 'ws-work')
  wsState = assignTabWorkspace(wsState, 'tab-g2', 'ws-general')
  wsState = assignTabWorkspace(wsState, 'tab-w-arch', 'ws-work')
  wsState = assignTabWorkspace(wsState, 'tab-w2', 'ws-work')
  wsState = assignTabWorkspace(wsState, 'tab-w3', 'ws-work')

  let tabs = [
    { id: 'tab-pin', pinned: true },
    { id: 'tab-g1', pinned: false },
    { id: 'tab-w1', pinned: false },
    { id: 'tab-g2', pinned: false },
    { id: 'tab-w-arch', pinned: false },
    { id: 'tab-w2', pinned: false },
    { id: 'tab-w3', pinned: false }
  ]
  const archived = new Set(['tab-w-arch'])
  const getWs = (id) => getTabWorkspaceId(wsState, id)

  // Step 1: Verify visible list in ws-work BEFORE closing any tab
  const before = partitionTabsForWorkspaceView({
    tabs,
    activeTabId: 'tab-w1',
    activeWorkspaceId: 'ws-work',
    getTabWorkspaceId: getWs,
    archivedTabIds: archived
  })
  assert.deepEqual(before.pinnedIds, ['tab-pin'])
  assert.deepEqual(before.visibleUnpinnedIds, ['tab-w1', 'tab-w2', 'tab-w3'])
  assert.deepEqual(before.archivedInWorkspaceIds, ['tab-w-arch'])
  assert.deepEqual(before.otherWorkspaceIds, ['tab-g1', 'tab-g2'])

  // Step 2: Close an INACTIVE tab (tab-w3) -> activeTab remains tab-w1, only tab-w3 removed
  tabs = tabs.filter((t) => t.id !== 'tab-w3')
  const afterInactiveClose = partitionTabsForWorkspaceView({
    tabs,
    activeTabId: 'tab-w1',
    activeWorkspaceId: 'ws-work',
    getTabWorkspaceId: getWs,
    archivedTabIds: archived
  })
  assert.deepEqual(afterInactiveClose.visibleUnpinnedIds, ['tab-w1', 'tab-w2'])
  assert.deepEqual(afterInactiveClose.archivedInWorkspaceIds, ['tab-w-arch'])

  // Step 3: Close ACTIVE tab (tab-w1, index 2). Next raw array element is tab-g2 (ws-general),
  // followed by tab-w-arch (archived). Policy MUST skip both and select tab-w2 in ws-work!
  const closedIdx = tabs.findIndex((t) => t.id === 'tab-w1')
  tabs = tabs.filter((t) => t.id !== 'tab-w1')
  const decision1 = selectNextActiveTabAfterClose({
    remainingTabs: tabs,
    closedIndex: closedIdx,
    activeWorkspaceId: 'ws-work',
    getTabWorkspaceId: getWs,
    archivedTabIds: archived
  })
  assert.equal(decision1.nextTabId, 'tab-w2')
  assert.equal(decision1.openNewTabInWorkspace, false)

  const afterActiveClose = partitionTabsForWorkspaceView({
    tabs,
    activeTabId: decision1.nextTabId,
    activeWorkspaceId: 'ws-work',
    getTabWorkspaceId: getWs,
    archivedTabIds: archived
  })
  assert.deepEqual(afterActiveClose.visibleUnpinnedIds, ['tab-w2'])
  assert.deepEqual(afterActiveClose.archivedInWorkspaceIds, ['tab-w-arch'])
  assert.deepEqual(afterActiveClose.otherWorkspaceIds, ['tab-g1', 'tab-g2'])

  // Step 4: Close last visible unpinned tab in ws-work (tab-w2) -> falls back to shared pinned tab
  // instead of jumping to ws-general or resurrecting tab-w-arch!
  const closedIdx2 = tabs.findIndex((t) => t.id === 'tab-w2')
  tabs = tabs.filter((t) => t.id !== 'tab-w2')
  const decision2 = selectNextActiveTabAfterClose({
    remainingTabs: tabs,
    closedIndex: closedIdx2,
    activeWorkspaceId: 'ws-work',
    getTabWorkspaceId: getWs,
    archivedTabIds: archived
  })
  assert.equal(decision2.nextTabId, 'tab-pin')
  assert.equal(decision2.openNewTabInWorkspace, false)

  // Step 5: Without pinned tabs, closing the last visible unpinned tab in ws-work opens a new tab
  // in ws-work instead of jumping to ws-general or resurrecting archived tabs!
  const decisionNoPin = selectNextActiveTabAfterClose({
    remainingTabs: tabs.filter((t) => !t.pinned),
    closedIndex: 0,
    activeWorkspaceId: 'ws-work',
    getTabWorkspaceId: getWs,
    archivedTabIds: archived
  })
  assert.equal(decisionNoPin.nextTabId, null)
  assert.equal(decisionNoPin.openNewTabInWorkspace, true)
})

test('source wiring preserves OAuth popups, tags newWindowRequest sources, and avoids stale splice/unpin workspace drops', () => {
  const mainWindow = read('app/src/main/mainWindow.ts')
  const viewManager = read('app/src/main/viewManager.ts')
  const browser = read('packages/services/src/lib/browser/browser.svelte.ts')
  const tabsSvc = read('packages/services/src/lib/tabs/tabs.svelte.ts')
  const core = read('app/src/renderer/Core/Core.svelte')
  const tabsList = read('app/src/renderer/Core/components/Tabs/TabsList/TabsList.svelte')

  // OAuth popup window allowance remains intact
  assert.match(mainWindow, /details\.disposition === 'new-window'[\s\S]*details\.frameName !== '' \|\| details\.features !== ''/)
  assert.match(mainWindow, /source: 'guest-window-open'/)
  assert.match(viewManager, /source: 'site-lock-navigation'/)

  // BrowserService uses TabAutoOpenTracker only for automatic sources
  assert.match(browser, /isAutomaticOpenSource\(details\.source\)/)
  assert.match(browser, /this\.autoOpenTracker\.findExisting/)
  assert.match(browser, /this\.autoOpenTracker\.trackCreate/)

  // TabsService uses immutable array update and workspace-aware close selection
  assert.doesNotMatch(tabsSvc, /this\.tabs\.splice\(/)
  assert.match(tabsSvc, /selectNextActiveTabAfterClose\(/)

  // Core registers workspace visibility provider, assigns all unpinned unmapped tabs,
  // and reads workspacesStore non-reactively on active-tab change so switching to an empty workspace never snaps back
  assert.match(core, /tabsService\.setWorkspaceVisibilityProvider\(/)
  assert.match(core, /if \(!tab\.pinned && !wsState\.tabWorkspaceMap\[tab\.id\]\)/)
  assert.match(core, /lastSyncedActiveTabId[\s\S]*const state = readStore\(workspacesStore\)/)

  // Horizontal TabsList aligns archive filtering and allows horizontal scroll without clipping
  assert.match(tabsList, /tabArchiveStore/)
  assert.match(tabsList, /overflow-x:\s*auto/)
})

test('site-lock never intercepts Lovable auth-bridge or cross-site OAuth handoffs into duplicate tabs', () => {
  const collectionKeys = buildCollectionSiteKeys(['https://lovable.dev/', 'https://x.com/'])
  const bootstrapUrl =
    'https://preview--demo.lovable.app/__l5e/auth/bootstrap?return_to=https%3A%2F%2Fpreview--demo.lovable.app%2Fdump%2F'
  const authBridgeUrl =
    'https://lovable.dev/auth-bridge?project_id=lovp_demo&return_url=' +
    encodeURIComponent(bootstrapUrl)
  const receiptUrl = 'https://preview--demo.lovable.app/dump/?__lovable_receipt=mat_demo'

  assert.equal(matchesCollectionSite('https://lovable.dev/projects/demo', collectionKeys), true)
  assert.equal(matchesCollectionSite(authBridgeUrl, collectionKeys), false)
  assert.equal(isCrossSiteNavigation(bootstrapUrl, authBridgeUrl), false)
  assert.equal(isCrossSiteNavigation(authBridgeUrl, bootstrapUrl), false)
  assert.equal(isCrossSiteNavigation(authBridgeUrl, receiptUrl), false)
  // Normal outbound navigation from the editor stays protected
  assert.equal(
    isCrossSiteNavigation('https://lovable.dev/projects/demo', 'https://preview--demo.lovable.app/dump/'),
    true
  )
})
