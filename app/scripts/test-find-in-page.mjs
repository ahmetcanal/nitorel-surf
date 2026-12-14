import assert from 'node:assert/strict'
import test from 'node:test'

import {
  formatFindMatchCounter,
  isStaleFindResult
} from '../src/renderer/Core/components/NavigationBar/findInPageState.ts'

test('formatFindMatchCounter formats empty, zero-match, and active-match states cleanly', () => {
  assert.equal(formatFindMatchCounter('', 0, 0, false), '')
  assert.equal(formatFindMatchCounter('', 5, 2, true), '')
  assert.equal(formatFindMatchCounter('nitorel', 0, 0, false), '')
  assert.equal(formatFindMatchCounter('nitorel', 0, 0, true), '0 / 0')
  assert.equal(formatFindMatchCounter('nitorel', 12, 3, true), '3 / 12')
  assert.equal(formatFindMatchCounter('nitorel', 4, 0, true), '1 / 4')
  assert.equal(formatFindMatchCounter('nitorel', 4, 9, true), '4 / 4')
})

test('isStaleFindResult ignores out-of-date request IDs and accepts current results', () => {
  assert.equal(isStaleFindResult(0, 1), false)
  assert.equal(isStaleFindResult(5, undefined), false)
  assert.equal(isStaleFindResult(5, 5), false)
  assert.equal(isStaleFindResult(5, 4), true)
  assert.equal(isStaleFindResult(5, 6), true)
})
