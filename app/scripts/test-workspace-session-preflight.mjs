import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const source = readFileSync(new URL('../../packages/services/src/lib/views/viewManager.svelte.ts', import.meta.url), 'utf8')
const method = source.slice(source.indexOf('private reusePooledViewIfPossible('), source.indexOf('  handleNewWindowRequest('))
const guard = method.indexOf("if (data.partition !== 'persist:horizon') return null")
test('partition guard is before either pool take', () => {
  assert.ok(guard >= 0)
  for (const pool of ['viewPoolWebPages.take()', 'viewPoolSurfProtocol.take()']) {
    assert.ok(method.indexOf(pool) > guard)
  }
})
test('default pool still uses persist:horizon', () => {
  assert.match(source, /partition: 'persist:horizon'/)
})
