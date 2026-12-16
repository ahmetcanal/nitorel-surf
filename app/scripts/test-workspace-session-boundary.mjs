import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isDedicatedSessionPartition, assertOrdinarySessionPartition } from '../src/main/workspaceSessionBoundary.ts'
const read = name => readFileSync(new URL(`../src/main/${name}`, import.meta.url), 'utf8')
test('dedicated partitions are blocked while ordinary ones stay unchanged', () => {
  for (const p of ['persist:nitorel-workspace-ws-general', 'persist:nitorel-workspace-ws-work', ' PERSIST:NITOREL-WORKSPACE-ws-a ', 'persist:nitorel-extension-lab']) {
    assert.equal(isDedicatedSessionPartition(p), true)
    assert.throws(() => assertOrdinarySessionPartition(p))
  }
  for (const p of [undefined, null, '', 'persist:horizon', 'persist:surf-app-session', 'incognito-abc']) {
    assert.equal(isDedicatedSessionPartition(p), false)
    assert.doesNotThrow(() => assertOrdinarySessionPartition(p))
  }
})
test('regular and recreated native views guard before opening session', () => {
  const src = read('viewManager.ts')
  assert.ok(src.indexOf('assertOrdinarySessionPartition(opts.partition)') < src.indexOf('session.fromPartition(parition)'))
  assert.match(src, /assertOrdinarySessionPartition\(this\.opts\.partition\)\s*const wcvSession = session\.fromPartition/)
})
test('both guest attachment paths deny dedicated partitions', () => {
  const src = read('mainWindow.ts')
  const parts = src.split("contents.on('will-attach-webview',")
  assert.equal(parts.length, 3)
  for (const part of parts.slice(1)) assert.match(part, /isDedicatedSessionPartition\(params\?\.partition\) \|\|\s*isDedicatedSessionPartition\(webPreferences\.partition\)\s*\) \{\s*event\.preventDefault\(\)/)
})
test('generic interception and adblock IPC cannot target dedicated profiles', () => {
  const src = read('ipcHandlers.ts')
  for (const name of ['setAdblockerState.on', 'getAdblockerState.handle', 'interceptRequestHeaders.handle']) {
    const part = src.slice(src.indexOf(`IPC_EVENTS_MAIN.${name}`)).split('\n  })')[0]
    assert.match(part, /isDedicatedSessionPartition\(partition\)/)
  }
})
test('normal browsing-data cleanup clears permissions of only selected session', () => {
  const src = read('privacyTools.ts').split('export async function clearBrowsingData')[1]
  assert.match(src, /assertOrdinarySessionPartition\(partition\)\s*const targetSession = session\.fromPartition/)
  assert.match(src, /clearSessionPermissions\(storagePath\)/)
  assert.doesNotMatch(src, /clearAllPermissions\(/)
})
test('late permission responses cannot restore closed-window permissions', () => {
  const src = read('permissionHandler.ts')
  assert.match(src, /if \(!_contents \|\| _contents\.isDestroyed\(\)\) \{\s*callback\(false\)\s*return\s*\}\s*const decision = response\.response === 0/)
})
