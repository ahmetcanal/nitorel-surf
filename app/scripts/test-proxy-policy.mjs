import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { PROXY_ENV_KEYS, shouldBypassSystemProxy } from '../src/main/proxyPolicy.ts'

const base = {
  platform: 'linux',
  argv: ['nitorel-surf'],
  env: {},
  hasExplicitProxySwitch: false,
  useSystemProxySetting: false
}
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

test('Linux connects directly by default', () => {
  assert.equal(shouldBypassSystemProxy(base), true)
  assert.equal(shouldBypassSystemProxy({ ...base, useSystemProxySetting: undefined }), true)
  assert.equal(shouldBypassSystemProxy({ ...base, useSystemProxySetting: 'yes' }), true)
})

test('the Settings switch, the flag, the env var or an explicit proxy keep the system proxy', () => {
  assert.equal(shouldBypassSystemProxy({ ...base, useSystemProxySetting: true }), false)
  assert.equal(shouldBypassSystemProxy({ ...base, argv: ['x', '--use-system-proxy'] }), false)
  assert.equal(shouldBypassSystemProxy({ ...base, env: { NITOREL_SURF_SYSTEM_PROXY: '1' } }), false)
  assert.equal(shouldBypassSystemProxy({ ...base, hasExplicitProxySwitch: true }), false)
})

test('other platforms always use the system proxy', () => {
  for (const platform of ['win32', 'darwin']) {
    assert.equal(shouldBypassSystemProxy({ ...base, platform }), false)
  }
  assert.deepEqual([...PROXY_ENV_KEYS].sort(), [
    'ALL_PROXY',
    'HTTPS_PROXY',
    'HTTP_PROXY',
    'all_proxy',
    'http_proxy',
    'https_proxy'
  ])
})

test('the setting is read from the profile and shown in Settings on Linux', () => {
  const index = read('../src/main/index.ts')
  const setup = index.slice(index.indexOf('const setupApplication ='))
  const proxyAt = setup.indexOf('configureProxy(getUserConfig().settings?.use_system_proxy)')
  assert.ok(proxyAt > setup.indexOf('initializePaths()'), 'read after the profile path is set')
  assert.ok(proxyAt < setup.indexOf('app.whenReady()'), 'switches are set before ready')
  assert.match(setup, /if \(process\.env\.NITOREL_SURF_BARE\) configureProxy\(false\)\s*\n[^\n]*\n\s*if \(runBareModeIfRequested\(\)\) return/)
  assert.match(read('../src/main/config.ts'), /use_system_proxy = false/)
  assert.match(read('../src/main/ipcHandlers.ts'), /typeof settings\.use_system_proxy !== 'boolean'/)
  const settings = read('../src/renderer/Settings/Settings.svelte')
  assert.match(settings, /\{#if isLinuxDesktop\}[\s\S]*settings\.use_system_proxy/)
})
