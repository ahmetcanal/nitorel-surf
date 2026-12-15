import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addSplitState, removeSplitState, getSplitTabIds, openSplitState, closeSplitState, reconcileSplitState, splitPaneGeometry } from '../src/renderer/Core/stores/splitViewModel.ts'
const initial = { secondaryTabId: null, ratio: 50 }
test('legacy two-pane shape and ratio remain compatible', () => {
  assert.deepEqual(openSplitState(initial, 'a', 'b'), { secondaryTabId: 'b', ratio: 50 })
  assert.deepEqual(closeSplitState(openSplitState(initial, 'a', 'b')), initial)
})
test('primary and duplicate ids rejected, four-pane cap enforced', () => {
  let s = initial
  for (const id of ['a', 'b', 'b', 'c', 'd', 'e']) s = addSplitState(s, 'a', id)
  assert.deepEqual(getSplitTabIds(s), ['b', 'c', 'd'])
  assert.equal(addSplitState(s, 'a', 'e'), s)
})
test('removing a pane preserves order and promotes next secondary', () => {
  let s = addSplitState(addSplitState(addSplitState(initial, 'a', 'b'), 'a', 'c'), 'a', 'd')
  s = removeSplitState(s, 'b')
  assert.equal(s.secondaryTabId, 'c')
  assert.deepEqual(getSplitTabIds(s), ['c', 'd'])
  assert.equal(removeSplitState(s, 'missing'), s)
})
test('closed and primary panes reconcile without duplicates', () => {
  const s = addSplitState(addSplitState(addSplitState(initial, 'a', 'b'), 'a', 'c'), 'a', 'd')
  assert.deepEqual(getSplitTabIds(reconcileSplitState(s, ['a','c','d'], 'c')), ['d'])
  assert.equal(reconcileSplitState(s, ['a','b','c','d'], 'a'), s)
})
test('three pane geometry reserves full left column, four pane geometry uses distinct quadrants', () => {
  assert.equal(splitPaneGeometry(0, 3).height, '100%')
  assert.equal(splitPaneGeometry(1, 3).x, splitPaneGeometry(2, 3).x)
  assert.notEqual(splitPaneGeometry(1, 3).y, splitPaneGeometry(2, 3).y)
  const positions = Array.from({length:4}, (_,i) => splitPaneGeometry(i,4)).map(p => `${p.x}/${p.y}`)
  assert.equal(new Set(positions).size, 4)
})
