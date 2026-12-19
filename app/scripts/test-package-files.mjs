import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'

const require = createRequire(import.meta.url)
const config = require('../build/electron-builder-config.js')()
// Match with the minimatch that electron-builder itself uses.
const builderRequire = createRequire(require.resolve('app-builder-lib/package.json'))
const minimatchModule = builderRequire('minimatch')
const minimatch = minimatchModule.minimatch ?? minimatchModule

const excluded = (file) =>
  config.files.some((pattern) => pattern.startsWith('!') && minimatch(file, pattern.slice(1), { dot: true }))

test('Linux packages leave out the musl build of @napi-rs/canvas only', () => {
  for (const arch of ['x64', 'arm64']) {
    assert.equal(
      excluded(`node_modules/@napi-rs/canvas-linux-${arch}-musl/skia.linux-${arch}-musl.node`),
      true,
      arch
    )
    assert.equal(
      excluded(`node_modules/@napi-rs/canvas-linux-${arch}-gnu/skia.linux-${arch}-gnu.node`),
      false,
      `${arch} gnu build must stay`
    )
  }
  assert.equal(excluded('node_modules/@napi-rs/canvas/index.js'), false)
})
