import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EXTENSION_LAB_PARTITION, labWebUrl, inspectExtensionManifest, extensionPageUrl } from '../src/main/extensionLabPolicy.ts'
import { adblockSiteStatus } from '../src/main/adblockAllowlist.ts'

test('extension lab partition is separate and persistent', () => {
  assert.match(EXTENSION_LAB_PARTITION, /^persist:/)
  assert.notEqual(EXTENSION_LAB_PARTITION, 'persist:horizon')
  assert.notEqual(EXTENSION_LAB_PARTITION, 'persist:surf-app-session')
})
test('lab only opens HTTP(S) navigation targets', () => {
  assert.equal(labWebUrl('https://example.com'), 'https://example.com/')
  for (const url of ['surf://surf/notebook', 'file:///etc/passwd', 'javascript:alert(1)', 'https://u:p@example.com', 'chrome-extension://abcd/a']) assert.equal(labWebUrl(url), null)
})
test('manifest includes host/content permissions and rejects privileged requests', () => {
  const manifest = { name: 'Sample', version: '1.0', manifest_version: 3, host_permissions: ['https://example.com/*'], content_scripts: [{ matches: ['https://example.org/*'] }] }
  assert.deepEqual(inspectExtensionManifest(manifest).permissions, ['https://example.com/*', 'https://example.org/*'])
  assert.throws(() => inspectExtensionManifest({ ...manifest, permissions: ['nativeMessaging'] }))
  assert.throws(() => inspectExtensionManifest({ ...manifest, optional_permissions: ['debugger'] }))
  assert.throws(() => inspectExtensionManifest({ ...manifest, manifest_version: 1 }))
})
test('extension popup cannot escape its extension origin', () => {
  const id = 'a'.repeat(32)
  assert.equal(extensionPageUrl(id, 'ui/popup.html'), `chrome-extension://${id}/ui/popup.html`)
  for (const path of ['../secret', '//other/path', 'https://example.com', '%2e%2e/secret', '/popup', 'ui\\popup.html']) assert.equal(extensionPageUrl(id, path), null)
})
test('shield reflects built-in, exact and inherited exceptions', () => {
  assert.equal(adblockSiteStatus('x.com'), 'builtin')
  assert.equal(adblockSiteStatus('auth.nitorel.com'), 'builtin')
  assert.equal(adblockSiteStatus('example.com', ['example.com']), 'user')
  assert.equal(adblockSiteStatus('sub.example.com', ['example.com']), 'inherited')
  assert.equal(adblockSiteStatus('notx.com'), 'none')
})
