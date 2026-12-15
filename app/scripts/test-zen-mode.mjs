import assert from 'node:assert/strict'
import { test } from 'node:test'
import { zenKeyAction } from '../src/main/zenModePolicy.ts'
const key = (key, extra = {}) => ({ type: 'keyDown', key, ...extra })
test('F8 toggles Zen, regardless of current state', () => {
  assert.equal(zenKeyAction(key('F8'), false), 'toggle')
  assert.equal(zenKeyAction(key('F8'), true), 'toggle')
})
test('Escape exits Zen only while active', () => {
  assert.equal(zenKeyAction(key('Escape'), true), 'exit')
  assert.equal(zenKeyAction(key('Escape'), false), null)
})
test('modified keys, keyup and normal page typing do not trigger Zen', () => {
  for (const extra of [{ control: true }, { alt: true }, { meta: true }, { shift: true }, { type: 'keyUp' }]) {
    assert.equal(zenKeyAction(key('F8', extra), false), null)
    assert.equal(zenKeyAction(key('Escape', extra), true), null)
  }
  assert.equal(zenKeyAction(key('a'), true), null)
})
test('holding the trigger does not repeatedly toggle', () => {
  assert.equal(zenKeyAction(key('F8', { isAutoRepeat: true }), true), 'consume')
})
