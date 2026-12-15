import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeTabGroups, addGroup, renameGroup, toggleGroup, removeGroup, moveGroupMember } from '../src/renderer/Core/stores/tabGroupsModel.ts'
const base = addGroup(addGroup(addGroup({groups: []}, 'a', 'w1', ' A '), 'b', 'w1', 'B'), 'c', 'w2', 'C')
test('create, rename, collapse, remove without changing tab records', () => {
  assert.equal(base.groups[0].name, 'A')
  const s = toggleGroup(renameGroup(base, 'a', 'Research'), 'a')
  assert.equal(s.groups[0].name, 'Research'); assert.equal(s.groups[0].collapsed, true)
  assert.equal(removeGroup(s, 'a').groups.length, 2)
  assert.equal(base.groups[0].name, 'A')
})
test('move between groups and ungroup without duplicate membership', () => {
  const s = moveGroupMember(moveGroupMember(base, 't1', 'a', 'w1'), 't1', 'b', 'w1')
  assert.deepEqual(s.groups[0].tabIds, []); assert.deepEqual(s.groups[1].tabIds, ['t1'])
  assert.equal(moveGroupMember(s, 't1', 'c', 'w1'), s)
  assert.ok(moveGroupMember(s, 't1', null, 'w1').groups.every(g => !g.tabIds.includes('t1')))
})
test('sanitize corrupt input and duplicate membership', () => {
  assert.deepEqual(normalizeTabGroups(null), {groups: []})
  const s = normalizeTabGroups({groups: [{id:'a',workspaceId:'w',name:'A',tabIds:['t','t']},{id:'b',workspaceId:'w',name:'B',tabIds:['t','z']},null]})
  assert.deepEqual(s.groups.map(g => g.tabIds), [['t'], ['z']])
})
