import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  shouldOpenNewWindowInGlance,
  shouldOpenArticleLinkInGlance
} from '../../packages/services/src/lib/browser/glanceLinkPolicy.ts'
import {
  tileTabIntoSplitGroup,
  findSplitGroupForTab,
  removeTabFromSplitGroupsState,
  dissolveSplitGroupState,
  swapSplitGroupPanesState,
  reconcileSplitGroupsState,
  splitGroupPaneGeometry,
  loadSplitViewState,
  saveSplitViewState
} from '../src/renderer/Core/stores/splitViewModel.ts'
import { resolveSplitDropSlot } from '../src/renderer/Core/stores/splitDragPolicy.ts'

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

test('Glance link routing opens _blank and pinned cross-site links in Glance while preserving auth/local/background tabs', () => {
  assert.equal(
    shouldOpenNewWindowInGlance(
      { url: 'https://arxiv.org/abs/1712.01208', disposition: 'foreground-tab', source: 'guest-window-open' },
      true
    ),
    true
  )
  assert.equal(
    shouldOpenNewWindowInGlance(
      { url: 'https://example.com/article', disposition: 'foreground-tab', source: 'site-lock-navigation' },
      true
    ),
    true
  )
  // Explicit background tabs (middle-click / Ctrl+Click) remain background tabs.
  assert.equal(
    shouldOpenNewWindowInGlance(
      { url: 'https://arxiv.org/abs/1712.01208', disposition: 'background-tab', source: 'guest-window-open' },
      true
    ),
    false
  )
  // Explicit context menu "Yeni Sekmede Aç" remains a tab.
  assert.equal(
    shouldOpenNewWindowInGlance(
      { url: 'https://arxiv.org/abs/1712.01208', disposition: 'foreground-tab', source: 'context-menu' },
      true
    ),
    false
  )
  // OAuth / localhost / checkout flows never get trapped in Glance.
  assert.equal(
    shouldOpenNewWindowInGlance(
      { url: 'https://accounts.google.com/o/oauth2/v2/auth', disposition: 'foreground-tab', source: 'guest-window-open' },
      true
    ),
    false
  )
  assert.equal(
    shouldOpenNewWindowInGlance(
      { url: 'http://127.0.0.1:47824/surf-callback', disposition: 'foreground-tab', source: 'guest-window-open' },
      true
    ),
    false
  )
  // Setting off disables automatic Glance routing.
  assert.equal(
    shouldOpenNewWindowInGlance(
      { url: 'https://arxiv.org/abs/1712.01208', disposition: 'foreground-tab', source: 'guest-window-open' },
      false
    ),
    false
  )
})

test('Article inline link policy routes external citations to Glance while skipping search engines and same-site links', () => {
  assert.equal(
    shouldOpenArticleLinkInGlance(
      'https://karpathy.medium.com/software-2-0-a64152b37c35',
      'https://arxiv.org/abs/1712.01208',
      true
    ),
    true
  )
  // Same root site (subdomains of medium.com) stays normal in-page navigation.
  assert.equal(
    shouldOpenArticleLinkInGlance(
      'https://karpathy.medium.com/software-2-0-a64152b37c35',
      'https://medium.com/about',
      true
    ),
    false
  )
  // Search engine result pages always navigate normally.
  assert.equal(
    shouldOpenArticleLinkInGlance(
      'https://www.google.com/search?q=software+2.0',
      'https://karpathy.medium.com/software-2-0-a64152b37c35',
      true
    ),
    false
  )
  assert.equal(
    shouldOpenArticleLinkInGlance(
      'https://karpathy.medium.com/software-2-0-a64152b37c35',
      'https://accounts.google.com/signin',
      true
    ),
    false
  )
})

test('Persistent SplitGroups tile 2, 3, and 4 panes accurately and survive switching/opening new tabs', () => {
  let state = { secondaryTabId: null, ratio: 50 }

  // 1) Drag B to right of A -> 2-pane columns [A, B]
  state = tileTabIntoSplitGroup(state, 'tab-a', 'tab-b', 'right')
  let group = findSplitGroupForTab(state, 'tab-a')
  assert.ok(group)
  assert.equal(group.layout, 'columns')
  assert.deepEqual(group.tabIds, ['tab-a', 'tab-b'])

  // 2) Drag C to bottom-right -> 3-pane left-main [A, B, C] (video 00:08 layout)
  state = tileTabIntoSplitGroup(state, 'tab-a', 'tab-c', 'bottom-right')
  group = findSplitGroupForTab(state, 'tab-a')
  assert.equal(group.layout, 'left-main')
  assert.deepEqual(group.tabIds, ['tab-a', 'tab-b', 'tab-c'])

  // 3) Opening a new standalone tab D or focusing B/C NEVER breaks the split group!
  const afterNewTab = reconcileSplitGroupsState(state, ['tab-a', 'tab-b', 'tab-c', 'tab-d'])
  assert.deepEqual(findSplitGroupForTab(afterNewTab, 'tab-a')?.tabIds, ['tab-a', 'tab-b', 'tab-c'])
  assert.deepEqual(findSplitGroupForTab(afterNewTab, 'tab-b')?.tabIds, ['tab-a', 'tab-b', 'tab-c'])
  assert.equal(findSplitGroupForTab(afterNewTab, 'tab-d'), null)

  // 4) Adding D to bottom-left -> 4-pane 2x2 grid
  const four = tileTabIntoSplitGroup(afterNewTab, 'tab-a', 'tab-d', 'bottom-left')
  const gridGroup = findSplitGroupForTab(four, 'tab-a')
  assert.equal(gridGroup?.layout, 'grid')
  assert.equal(gridGroup?.tabIds.length, 4)

  // 5) Geometry produces distinct non-overlapping slots for 3-pane left-main and 4-pane grid
  const g0 = splitGroupPaneGeometry(0, group)
  const g1 = splitGroupPaneGeometry(1, group)
  const g2 = splitGroupPaneGeometry(2, group)
  assert.equal(g0.height, '100%')
  assert.equal(g1.x, g2.x)
  assert.notEqual(g1.y, g2.y)

  const quadPositions = [0, 1, 2, 3].map((i) => {
    const g = splitGroupPaneGeometry(i, gridGroup)
    return `${g.x}|${g.y}`
  })
  assert.equal(new Set(quadPositions).size, 4)

  // 6) Swap panes works without race/data loss
  const swapped = swapSplitGroupPanesState(
    tileTabIntoSplitGroup({ secondaryTabId: null, ratio: 50 }, 'tab-a', 'tab-b', 'left'),
    'split-tab-b'
  )
  assert.deepEqual(findSplitGroupForTab(swapped, 'tab-a')?.tabIds, ['tab-a', 'tab-b'])

  // 7) Removing a pane or closing a tab reflows 3 -> 2 -> dissolved cleanly
  const backToTwo = removeTabFromSplitGroupsState(state, 'tab-c')
  assert.equal(findSplitGroupForTab(backToTwo, 'tab-a')?.layout, 'columns')
  assert.deepEqual(findSplitGroupForTab(backToTwo, 'tab-a')?.tabIds, ['tab-a', 'tab-b'])

  const dissolved = dissolveSplitGroupState(backToTwo, findSplitGroupForTab(backToTwo, 'tab-a').id)
  assert.equal(findSplitGroupForTab(dissolved, 'tab-a'), null)

  // 8) Persistence round-trip keeps groups intact
  const mem = new Map()
  const storage = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => mem.set(k, v)
  }
  saveSplitViewState(state, storage)
  const restored = loadSplitViewState(storage)
  assert.deepEqual(findSplitGroupForTab(restored, 'tab-a')?.tabIds, ['tab-a', 'tab-b', 'tab-c'])
})

test('resolveSplitDropSlot resolves left/right for 1 pane and quadrants for 2-3 panes', () => {
  const rect = { left: 200, top: 100, width: 1000, height: 800 }
  assert.equal(resolveSplitDropSlot(300, 400, rect, 1), 'left')
  assert.equal(resolveSplitDropSlot(900, 400, rect, 1), 'right')
  assert.equal(resolveSplitDropSlot(900, 700, rect, 2), 'bottom-right')
  assert.equal(resolveSplitDropSlot(900, 200, rect, 2), 'top-right')
  assert.equal(resolveSplitDropSlot(300, 700, rect, 2), 'bottom-left')
})

test('PiP window, Glance modal, and Sidebar Split Group wiring invariants hold', () => {
  const pipWin = read('../src/main/pipWindow.ts')
  const viewMgr = read('../src/main/viewManager.ts')
  const glanceModal = read('../src/renderer/Core/components/NavigationBar/GlanceModal.svelte')
  const sidebar = read('../src/renderer/Core/components/Tabs/VerticalTabsList.svelte')
  const core = read('../src/renderer/Core/Core.svelte')

  // PiP window is sandboxed, alwaysOnTop, zero-preload, and guards viewManager reparenting
  assert.match(pipWin, /sandbox:\s*true/)
  assert.match(pipWin, /contextIsolation:\s*true/)
  assert.match(pipWin, /nodeIntegration:\s*false/)
  assert.match(pipWin, /alwaysOnTop:\s*true/)
  assert.match(viewMgr, /detachForPip\(/)
  assert.match(viewMgr, /reattachFromPip\(/)

  // Glance modal promotes cleanly to new tab and navigates in-place for nested links
  assert.match(glanceModal, /Yeni Sekmeye Taşı/)
  assert.match(glanceModal, /isGlanceWebContentsId/)
  assert.match(glanceModal, /navigateInGlance/)

  // Sidebar visually groups split tabs into a split-group card
  assert.match(sidebar, /data-split-group-card/)
  assert.match(sidebar, /Bölünmüş ·/)
  assert.match(sidebar, /dissolveSplitGroup/)

  // Core renders main-DOM split drop overlay & per-pane headers
  assert.match(core, /data-split-drop-overlay/)
  assert.match(core, /split-pane-header/)
  assert.match(core, /pip-placeholder/)

  // Split pane activation must never steal focus from primary pane or ping-pong FOCUS_CHANGED
  const svcViewMgr = read('../../packages/services/src/lib/views/viewManager.svelte.ts')
  assert.match(svcViewMgr, /WebContentsViewActionType\.ACTIVATE,\s*\{\s*focus:\s*false\s*\}/)
  assert.match(viewMgr, /opts\?\.focus === false && !view\.isOverlay/)
  assert.match(core, /suppressSplitFocusSyncUntil/)
})
