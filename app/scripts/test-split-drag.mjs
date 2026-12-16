import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  canAcceptSplitDrop,
  computeSplitDropOverlayBounds,
  resolveSplitDropSide
} from '../src/renderer/Core/stores/splitDragPolicy.ts'

test('canAcceptSplitDrop validates dragged tab or URL against active and existing split panes', () => {
  assert.equal(
    canAcceptSplitDrop({
      draggedTabId: 'tab-2',
      draggedUrl: null,
      activeTabId: 'tab-1',
      splitTabIds: []
    }),
    true
  )
  assert.equal(
    canAcceptSplitDrop({
      draggedTabId: 'tab-1',
      draggedUrl: null,
      activeTabId: 'tab-1',
      splitTabIds: []
    }),
    false
  )
  assert.equal(
    canAcceptSplitDrop({
      draggedTabId: 'tab-2',
      draggedUrl: null,
      activeTabId: 'tab-1',
      splitTabIds: ['tab-2']
    }),
    false
  )
  assert.equal(
    canAcceptSplitDrop({
      draggedTabId: 'tab-5',
      draggedUrl: null,
      activeTabId: 'tab-1',
      splitTabIds: ['tab-2', 'tab-3', 'tab-4']
    }),
    false
  )
  assert.equal(
    canAcceptSplitDrop({
      draggedTabId: null,
      draggedUrl: 'https://nitorel.com/profil',
      activeTabId: 'tab-1',
      splitTabIds: []
    }),
    true
  )
  assert.equal(
    canAcceptSplitDrop({
      draggedTabId: null,
      draggedUrl: 'javascript:alert(1)',
      activeTabId: 'tab-1',
      splitTabIds: []
    }),
    false
  )
})

test('resolveSplitDropSide and computeSplitDropOverlayBounds produce clean geometry', () => {
  assert.equal(resolveSplitDropSide(300, 200, 1000), 'left')
  assert.equal(resolveSplitDropSide(750, 200, 1000), 'right')
  assert.equal(resolveSplitDropSide(Number.NaN, 200, 1000), 'right')

  assert.deepEqual(
    computeSplitDropOverlayBounds({ left: 260.4, top: 44.6, width: 1200.2, height: 800.8 }),
    { x: 260, y: 45, width: 1200, height: 801 }
  )
  assert.equal(computeSplitDropOverlayBounds({ left: 0, top: 0, width: 80, height: 800 }), null)
})

test('Core and tab drag sources wire split-view drag overlay cleanly', () => {
  const core = readFileSync(new URL('../src/renderer/Core/Core.svelte', import.meta.url), 'utf8')
  const vtab = readFileSync(
    new URL('../src/renderer/Core/components/Tabs/VerticalBaseTabItem.svelte', import.meta.url),
    'utf8'
  )
  const pinned = readFileSync(
    new URL('../src/renderer/Core/components/Tabs/VerticalPinnedTab.svelte', import.meta.url),
    'utf8'
  )
  const col = readFileSync(
    new URL('../src/renderer/Core/components/Tabs/SidebarCollectionsNode.svelte', import.meta.url),
    'utf8'
  )

  assert.match(core, /data-split-drop-overlay/)
  assert.match(core, /data-split-drop-zone="left"/)
  assert.match(core, /data-split-drop-zone="right"/)
  assert.match(vtab, /startSplitDrag\(/)
  assert.doesNotMatch(vtab, /function handleDragStart[\s\S]{0,200}setActiveTab/)
  assert.match(pinned, /startSplitDrag\(/)
  assert.match(col, /startSplitDrag\(/)
})
