import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'

test('packaged runtime enforces production Electron security fuses', () => {
  const source = readFileSync(new URL('../build/afterpack.js', import.meta.url), 'utf8')
  assert.match(source, /\[FuseV1Options\.RunAsNode\]: false/)
  assert.match(source, /\[FuseV1Options\.EnableCookieEncryption\]: true/)
  assert.match(source, /\[FuseV1Options\.EnableNodeOptionsEnvironmentVariable\]: false/)
  assert.match(source, /\[FuseV1Options\.EnableNodeCliInspectArguments\]: false/)
  assert.match(source, /\[FuseV1Options\.OnlyLoadAppFromAsar\]: true/)
})
