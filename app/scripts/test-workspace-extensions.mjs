import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { inspectExtensionManifest } from '../src/main/extensionLabPolicy.ts'
import {
  MAX_EXTENSIONS_PER_WORKSPACE,
  assertSupportedExtensionSourcePath,
  clearRegistryWorkspace,
  createEmptyWorkspaceExtensionsRegistry,
  extractExtensionUiPaths,
  normalizeWorkspaceExtensionsRegistry,
  removeRegistryExtension,
  upsertRegistryExtension,
  workspaceExtensionPartitionForId
} from '../src/main/workspaceExtensionsPolicy.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

const EXT_A = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const EXT_B = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'

test('workspace extensions target strictly isolated persist:nitorel-workspace-* partitions and never persist:horizon', () => {
  assert.equal(workspaceExtensionPartitionForId('ws-work'), 'persist:nitorel-workspace-ws-work')
  assert.equal(
    workspaceExtensionPartitionForId('ws-research'),
    'persist:nitorel-workspace-ws-research'
  )
  assert.throws(() => workspaceExtensionPartitionForId('horizon'))
  assert.throws(() => workspaceExtensionPartitionForId('persist:horizon'))
  assert.throws(() => workspaceExtensionPartitionForId('../escape'))
})

test('.crx files are explicitly rejected because verified CRX3 signature validation is unavailable', () => {
  assert.throws(() => assertSupportedExtensionSourcePath('/tmp/bitwarden.crx'), /\.crx/i)
  assert.throws(() => assertSupportedExtensionSourcePath('C:\\Downloads\\ext.CRX'), /\.crx/i)
  assert.equal(
    assertSupportedExtensionSourcePath('/opt/extensions/darkreader-mv3'),
    '/opt/extensions/darkreader-mv3'
  )
})

test('manifest inspection rejects nativeMessaging and debugger permissions while surfacing declared permissions', () => {
  const ok = inspectExtensionManifest({
    manifest_version: 3,
    name: 'Workspace Helper',
    version: '1.2.3',
    permissions: ['storage', 'activeTab'],
    host_permissions: ['https://example.com/*'],
    content_scripts: [{ matches: ['https://example.com/*'], js: ['content.js'] }]
  })
  assert.equal(ok.name, 'Workspace Helper')
  assert.deepEqual(ok.permissions, ['activeTab', 'https://example.com/*', 'storage'])

  assert.throws(() =>
    inspectExtensionManifest({
      manifest_version: 3,
      name: 'Bad Ext',
      version: '1.0.0',
      permissions: ['nativeMessaging']
    })
  )
  assert.throws(() =>
    inspectExtensionManifest({
      manifest_version: 3,
      name: 'Bad Ext 2',
      version: '1.0.0',
      permissions: ['debugger']
    })
  )
})

test('registry enforces A/B workspace isolation, restart normalization, removal, and workspace reset', () => {
  let reg = createEmptyWorkspaceExtensionsRegistry()
  reg = upsertRegistryExtension(reg, 'ws-work', {
    id: EXT_A,
    path: '/opt/ext-a',
    name: 'Ext A',
    version: '1.0.0',
    manifestVersion: 3,
    permissions: ['storage'],
    installedAt: '2026-12-18T00:00:00.000Z'
  })

  // Workspace A has EXT_A; Workspace B remains empty (zero leakage)
  assert.equal(reg.byWorkspace['ws-work']?.length, 1)
  assert.equal(reg.byWorkspace['ws-research'], undefined)

  // Simulate restart by serializing & normalizing persisted JSON (also drops invalid/crx entries)
  const raw = JSON.parse(JSON.stringify(reg))
  raw.byWorkspace['ws-research'] = [
    {
      id: EXT_B,
      path: '/tmp/unverified.crx',
      name: 'CRX',
      version: '1.0.0',
      manifestVersion: 3,
      permissions: []
    }
  ]
  raw.byWorkspace['not-a-workspace'] = reg.byWorkspace['ws-work']
  const restored = normalizeWorkspaceExtensionsRegistry(raw)
  assert.equal(restored.byWorkspace['ws-work']?.length, 1)
  assert.equal(restored.byWorkspace['ws-work']?.[0].id, EXT_A)
  assert.equal(restored.byWorkspace['ws-research'], undefined)
  assert.equal(restored.byWorkspace['not-a-workspace'], undefined)

  // Removal clears only target extension in target workspace
  const afterRemove = removeRegistryExtension(restored, 'ws-work', EXT_A)
  assert.equal(afterRemove.byWorkspace['ws-work'], undefined)

  // Resetting workspace A does not affect workspace B
  let both = upsertRegistryExtension(reg, 'ws-research', {
    id: EXT_B,
    path: '/opt/ext-b',
    name: 'Ext B',
    version: '2.0.0',
    manifestVersion: 3,
    permissions: [],
    installedAt: '2026-12-18T00:00:00.000Z'
  })
  both = clearRegistryWorkspace(both, 'ws-work')
  assert.equal(both.byWorkspace['ws-work'], undefined)
  assert.equal(both.byWorkspace['ws-research']?.length, 1)
  assert.equal(MAX_EXTENSIONS_PER_WORKSPACE, 20)
})

test('extension UI paths block traversal and extract valid popup/options pages', () => {
  const valid = extractExtensionUiPaths(EXT_A, {
    action: { default_popup: 'popup/index.html' },
    options_ui: { page: 'options.html' }
  })
  assert.equal(valid.popupPath, 'popup/index.html')
  assert.equal(valid.optionsPath, 'options.html')

  const invalid = extractExtensionUiPaths(EXT_A, {
    action: { default_popup: '../escape.html' },
    options_page: 'https://evil.example/opts.html'
  })
  assert.equal(invalid.popupPath, null)
  assert.equal(invalid.optionsPath, null)
})

test('source wiring enforces IPC sender boundaries, allowFileAccess: false, and keeps built-in password vault & adblocker intact', () => {
  const extMgr = read('app/src/main/workspaceExtensions.ts')
  const ipc = read('app/src/main/ipcHandlers.ts')
  const inc = read('app/src/main/incognitoWindow.ts')
  const boundary = read('app/src/main/workspaceSessionBoundary.ts')
  const adblock = read('app/src/main/adblocker.ts')
  const vault = read('app/src/main/passwordVaultStore.ts')

  assert.match(extMgr, /allowFileAccess:\s*false/)
  assert.match(extMgr, /workspaceExtensionPartitionForId/)
  assert.doesNotMatch(extMgr, /persist:horizon/)
  assert.match(
    ipc,
    /workspace-extensions:list[\s\S]*?!validateIPCSender\(event\) \|\| !isCoreDocument/
  )
  assert.match(
    ipc,
    /workspace-extensions:install[\s\S]*?!validateIPCSender\(event\) \|\| !isCoreDocument/
  )
  assert.match(
    ipc,
    /workspace-extensions:remove[\s\S]*?!validateIPCSender\(event\) \|\| !isCoreDocument/
  )
  assert.match(
    ipc,
    /workspace-extensions:open-page[\s\S]*?!validateIPCSender\(event\) \|\| !isCoreDocument/
  )
  assert.match(inc, /hydrateWorkspaceExtensions\(workspace\.id\)/)
  assert.match(inc, /clearWorkspaceExtensions\(workspace\.id\)/)

  // Session boundary and built-in flows untouched
  assert.match(boundary, /name\.startsWith\('persist:nitorel-workspace-'\)/)
  assert.match(adblock, /ElectronBlocker/)
  assert.match(vault, /nitorel-passwords\.vault/)
})
