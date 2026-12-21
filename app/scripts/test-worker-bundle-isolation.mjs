import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

// Worker entries run from app.asar.unpacked (see asarUnpack in electron-builder-config.js).
// A local module imported by a worker and by the main process lands in a shared Rollup chunk
// inside app.asar, which the unpacked worker cannot load. That broke the ad block engine in
// packaged builds, so every local module a worker loads must be worker-only.
const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const mainDir = join(appDir, 'src/main')
const workersDir = join(mainDir, 'workers')

const valueImports = (file) => {
  const src = readFileSync(file, 'utf8')
  const specs = []
  const re = /^\s*(import|export)\s+(?!type\b)[^'"]*?from\s+['"](\.[^'"]+)['"]/gm
  for (const m of src.matchAll(re)) specs.push(m[2])
  for (const m of src.matchAll(/^\s*import\s+['"](\.[^'"]+)['"]/gm)) specs.push(m[1])
  return specs
    .map((spec) => {
      const base = resolve(dirname(file), spec)
      return [base, `${base}.ts`, join(base, 'index.ts')].find(
        (p) => existsSync(p) && statSync(p).isFile()
      )
    })
    .filter(Boolean)
}

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : []
  )

test('modules loaded by a worker are never imported by the main process', () => {
  const workers = walk(workersDir)
  assert.ok(workers.some((w) => w.endsWith('adblockEngine.ts')))
  const workerModules = new Set()
  const queue = [...workers]
  while (queue.length) {
    for (const dep of valueImports(queue.pop())) {
      if (!workerModules.has(dep)) {
        workerModules.add(dep)
        queue.push(dep)
      }
    }
  }
  const mainFiles = walk(mainDir).filter((f) => !f.startsWith(workersDir) && !workerModules.has(f))
  const shared = []
  for (const file of mainFiles) {
    for (const dep of valueImports(file)) {
      if (workerModules.has(dep)) shared.push(`${relative(appDir, file)} -> ${relative(appDir, dep)}`)
    }
  }
  assert.deepEqual(shared, [])
})

test('the ad block worker gets its bridged fetch from a worker-only module', () => {
  const worker = readFileSync(join(workersDir, 'adblockEngine.ts'), 'utf8')
  assert.match(worker, /from '\.\.\/adblockBridgedFetch'/)
  const bridge = readFileSync(join(mainDir, 'adblockBridgedFetch.ts'), 'utf8')
  assert.match(bridge, /^import type \{[^}]+\} from '\.\/adblockListFetch'/m)
})
