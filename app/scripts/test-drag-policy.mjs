import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isSafeResourceId, safeImageExtension } from '../src/main/dragPolicy.ts'

test('isSafeResourceId accepts plain resource identifiers and rejects traversal', () => {
  assert.equal(isSafeResourceId('res-1234_abcd'), true)
  assert.equal(isSafeResourceId('0195c3f0-1234-7000-8000-000000000001'), true)

  assert.equal(isSafeResourceId(''), false)
  assert.equal(isSafeResourceId('.'), false)
  assert.equal(isSafeResourceId('..'), false)
  assert.equal(isSafeResourceId('../secret'), false)
  assert.equal(isSafeResourceId('a/b'), false)
  assert.equal(isSafeResourceId('a\\b'), false)
  assert.equal(isSafeResourceId('a..b'), false)
  assert.equal(isSafeResourceId('id:stream'), false)
  assert.equal(isSafeResourceId('bad\nid'), false)
  assert.equal(isSafeResourceId(null), false)
})

test('safeImageExtension allows only raster image subtypes and rejects traversal or svg', () => {
  assert.equal(safeImageExtension('image/png'), 'png')
  assert.equal(safeImageExtension('image/jpeg'), 'jpg')
  assert.equal(safeImageExtension('image/webp; charset=binary'), 'webp')
  assert.equal(safeImageExtension('IMAGE/AVIF'), 'avif')

  assert.equal(safeImageExtension('image/svg+xml'), null)
  assert.equal(safeImageExtension('image/../../.bashrc'), null)
  assert.equal(safeImageExtension('image/png/../../../evil'), null)
  assert.equal(safeImageExtension('application/pdf'), null)
  assert.equal(safeImageExtension(''), null)
  assert.equal(safeImageExtension(undefined), null)
})
