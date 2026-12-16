import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeArchive, archiveCandidates, addArchivedIds, removeArchivedIds } from '../src/renderer/Core/stores/tabArchiveModel.ts'
const base = {minutes: 1, ids: []}
const observation = {tabId: 'a', state:'background', idleMs:60_000, sleeping:false, observedBlockers:[]}
test('opt-in, threshold and valid observations', () => {
  assert.deepEqual(archiveCandidates(normalizeArchive(null), [observation]), [])
  assert.deepEqual(archiveCandidates(base,[observation]), ['a'])
  for (const p of [{idleMs:59999},{idleMs:NaN},{state:'selected'},{state:'unobserved'},{idleMs:null}]) assert.deepEqual(archiveCandidates(base,[{...observation,...p}]), [])
})
test('all safety blockers prevent archiving', () => {
  for (const reason of ['pinned','protected-view','loading','media-reported','form-activity','media-activity','pending-download','pending-ai-work','not-external-page','not-mounted']) assert.deepEqual(archiveCandidates(base,[{...observation,observedBlockers:[reason]}]), [])
})
test('already sleeping background tabs can be classified without unloading', () => {
  assert.deepEqual(archiveCandidates(base,[{...observation,sleeping:true,observedBlockers:['not-mounted']}]), ['a'])
  assert.deepEqual(archiveCandidates(base,[{...observation,sleeping:true,observedBlockers:['not-mounted','protected-view']}]), [])
})
test('restore is lossless and IDs are deduplicated', () => {
  const s = addArchivedIds(base,['a','b','a'])
  assert.deepEqual(s.ids,['a','b']); assert.deepEqual(archiveCandidates(s,[observation]),[])
  assert.deepEqual(removeArchivedIds(s,['a']).ids,['b']); assert.deepEqual(base.ids,[])
  assert.deepEqual(normalizeArchive(JSON.parse(JSON.stringify(s))),s)
})
test('invalid persisted state defaults to disabled', () => {
  assert.deepEqual(normalizeArchive({minutes:-1,ids:['a','a',null,'']}),{minutes:0,ids:['a']})
})
