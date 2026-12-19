import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const mainDir = new URL('../src/main/', import.meta.url)

test('every isolated-world feature uses its own world id', () => {
  // A shared id lets one feature see (and clobber) another feature's globals in the page.
  const ids = new Map()
  for (const file of readdirSync(mainDir, { recursive: true })) {
    if (!String(file).endsWith('.ts')) continue
    const source = readFileSync(new URL(String(file), mainDir), 'utf8')
    for (const match of source.matchAll(/const (\w+_WORLD_ID) = (\d+)/g)) {
      const owner = `${file}:${match[1]}`
      assert.ok(!ids.has(match[2]), `world id ${match[2]} used by ${ids.get(match[2])} and ${owner}`)
      ids.set(match[2], owner)
    }
  }
  assert.ok(ids.size >= 7, `expected the known isolated worlds, found ${ids.size}`)
  // World 0 is the page's main world; ids below 1000 are left to Electron and extensions.
  for (const id of ids.keys()) assert.ok(Number(id) >= 1000, `world id ${id} is too low`)
})
