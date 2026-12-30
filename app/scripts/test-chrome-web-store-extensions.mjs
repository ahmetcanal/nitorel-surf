import assert from 'node:assert/strict'
import { createHash, createSign, generateKeyPairSync } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { ZipWriter, Uint8ArrayWriter, TextReader } from '@zip.js/zip.js'

import {
  COMPAT_CHROME_PROD_VERSION,
  EXTENSION_COMPAT_SHIM_FILE,
  EXTENSION_COMPAT_SHIM_SOURCE,
  EXTENSION_SW_SHIM_BASENAME,
  MAX_BROWSER_EXTENSIONS,
  NITOREL_PROTECTED_EXCLUDE_MATCHES,
  buildChromeWebStoreCrxUrl,
  buildExtensionServiceWorkerShim,
  createEmptyBrowserExtensionsRegistry,
  extractChromeWebStoreExtensionId,
  hardenExtensionManifestForSurf,
  isMinimumChromeVersionExceeding,
  normalizeBrowserExtensionsRegistry,
  removeBrowserExtensionEntry,
  updateBrowserExtensionFlags,
  upsertBrowserExtension
} from '../src/main/chromeWebStorePolicy.ts'
import {
  crxIdBytesToExtensionId,
  extractVerifiedCrxZip,
  sanitizeZipEntryRelPath,
  verifyCrx3Buffer
} from '../src/main/crx3Verifier.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

function encodeVarint(value) {
  const bytes = []
  let v = value
  while (v >= 0x80) {
    bytes.push((v & 0x7f) | 0x80)
    v = Math.floor(v / 128)
  }
  bytes.push(v)
  return Buffer.from(bytes)
}

function encodeBytesField(fieldNumber, payload) {
  const tag = encodeVarint(fieldNumber * 8 + 2)
  const len = encodeVarint(payload.length)
  return Buffer.concat([tag, len, payload])
}

async function buildSignedCrx3(files) {
  const zipOut = new Uint8ArrayWriter()
  const writer = new ZipWriter(zipOut)
  for (const [name, content] of Object.entries(files)) {
    await writer.add(name, new TextReader(content))
  }
  await writer.close()
  const zipBytes = Buffer.from(await zipOut.getData())

  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' })
  const crxId = createHash('sha256').update(spkiDer).digest().subarray(0, 16)
  const extensionId = crxIdBytesToExtensionId(crxId)

  const signedHeaderData = encodeBytesField(1, crxId)
  const signedLenBuf = Buffer.alloc(4)
  signedLenBuf.writeUInt32LE(signedHeaderData.length, 0)

  const signer = createSign('SHA256')
  signer.update(Buffer.from('CRX3 SignedData\x00', 'ascii'))
  signer.update(signedLenBuf)
  signer.update(signedHeaderData)
  signer.update(zipBytes)
  const signature = signer.sign(privateKey)

  const proof = Buffer.concat([encodeBytesField(1, spkiDer), encodeBytesField(2, signature)])
  const header = Buffer.concat([encodeBytesField(2, proof), encodeBytesField(10000, signedHeaderData)])

  const preamble = Buffer.alloc(12)
  preamble.write('Cr24', 0, 'ascii')
  preamble.writeUInt32LE(3, 4)
  preamble.writeUInt32LE(header.length, 8)

  return {
    crxBytes: Buffer.concat([preamble, header, zipBytes]),
    extensionId,
    zipBytes
  }
}

test('extractChromeWebStoreExtensionId parses new/legacy Chrome Web Store URLs and raw IDs', () => {
  const sampleId = 'cjpalhdlnbpafiamejdnhcphjbkeiagm'
  assert.equal(
    extractChromeWebStoreExtensionId(`https://chromewebstore.google.com/detail/ublock-origin/${sampleId}`),
    sampleId
  )
  assert.equal(
    extractChromeWebStoreExtensionId(`https://chromewebstore.google.com/detail/${sampleId}?hl=tr`),
    sampleId
  )
  assert.equal(
    extractChromeWebStoreExtensionId(`https://chrome.google.com/webstore/detail/dark-reader/${sampleId}/related`),
    sampleId
  )
  assert.equal(extractChromeWebStoreExtensionId(sampleId.toUpperCase()), sampleId)

  // Non-store URLs and invalid IDs must return null
  assert.equal(extractChromeWebStoreExtensionId('https://example.com/detail/' + sampleId), null)
  assert.equal(extractChromeWebStoreExtensionId('https://chromewebstore.google.com/'), null)
  assert.equal(extractChromeWebStoreExtensionId('zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz'), null)
})

test('buildChromeWebStoreCrxUrl builds official Chromium CRX3 endpoint and rejects invalid IDs', () => {
  const sampleId = 'eimadpbcbfnmbkopoojfekhnkhdbieeh'
  const url = buildChromeWebStoreCrxUrl(sampleId, '146.0.7680.178')
  assert.match(url, /^https:\/\/clients2\.google\.com\/service\/update2\/crx\?/)
  assert.match(url, /prodversion=146\.0\.7680\.178/)
  assert.match(url, /acceptformat=crx3/)
  assert.match(url, new RegExp(`id%3D${sampleId}%26uc`))

  assert.throws(() => buildChromeWebStoreCrxUrl('not-an-id', '146.0.0.0'))
})

test('hardenExtensionManifestForSurf blocks *.nitorel.com and *.nitorel.surf in content scripts and host permissions', () => {
  const manifest = {
    manifest_version: 3,
    name: 'Test Extension',
    version: '1.0.0',
    permissions: ['storage', 'https://nitorel.com/*'],
    host_permissions: ['<all_urls>', 'https://app.nitorel.com/*', 'https://nitorel.surf/*', 'https://example.com/*'],
    content_scripts: [
      {
        matches: ['<all_urls>'],
        exclude_matches: ['*://*.nitorel.com/*', '*://bank.example/*'],
        js: ['content.js']
      }
    ]
  }

  const hardened = hardenExtensionManifestForSurf(manifest)
  const excludes = hardened.content_scripts[0].exclude_matches
  for (const pattern of NITOREL_PROTECTED_EXCLUDE_MATCHES) {
    assert.ok(excludes.includes(pattern), `missing exclude pattern ${pattern}`)
  }
  assert.equal(
    excludes.filter((p) => p === '*://*.nitorel.com/*').length,
    1,
    'exclude_matches should not duplicate existing patterns'
  )
  assert.ok(excludes.includes('*://bank.example/*'))
  assert.deepEqual(hardened.host_permissions, ['<all_urls>', 'https://example.com/*'])
  assert.deepEqual(hardened.permissions, ['storage'])
})

test('isMinimumChromeVersionExceeding and manifest compatibility hardening handle newer store manifests and CRX key preservation', () => {
  assert.equal(isMinimumChromeVersionExceeding('156', '148.0.7778.280'), true)
  assert.equal(isMinimumChromeVersionExceeding('148.0.7778.281', '148.0.7778.280'), true)
  assert.equal(isMinimumChromeVersionExceeding('148', '148.0.7778.280'), false)
  assert.equal(isMinimumChromeVersionExceeding('120.0', '148.0.7778.280'), false)
  assert.equal(isMinimumChromeVersionExceeding(undefined, '148.0.7778.280'), false)
  assert.equal(isMinimumChromeVersionExceeding('not-a-version', '148.0.7778.280'), false)

  const newerManifest = {
    manifest_version: 3,
    name: 'Hover Zoom+',
    version: '1.2.0',
    minimum_chrome_version: '156'
  }
  const hardenedNewer = hardenExtensionManifestForSurf(newerManifest, {
    currentChromeVersion: '148.0.7778.280',
    crxPublicKeyBase64: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A'
  })
  assert.equal('minimum_chrome_version' in hardenedNewer, false)
  assert.equal(hardenedNewer.key, 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A')
  assert.equal(newerManifest.minimum_chrome_version, '156', 'must not mutate source manifest')

  const olderManifest = {
    manifest_version: 3,
    name: 'Older MinVer',
    version: '1.0.0',
    minimum_chrome_version: '120',
    key: 'EXISTING_KEY'
  }
  const hardenedOlder = hardenExtensionManifestForSurf(olderManifest, {
    currentChromeVersion: '148.0.7778.280',
    crxPublicKeyBase64: 'SHOULD_NOT_OVERWRITE'
  })
  assert.equal(hardenedOlder.minimum_chrome_version, '120')
  assert.equal(hardenedOlder.key, 'EXISTING_KEY')
  assert.equal(COMPAT_CHROME_PROD_VERSION, '9999.0.9999.0')
})

test('extension compatibility shim wraps service workers in-directory, skips MAIN world scripts, and stays idempotent', () => {
  const swClassic = buildExtensionServiceWorkerShim('js/background.js', false)
  assert.deepEqual(swClassic, {
    shimRelPath: `js/${EXTENSION_SW_SHIM_BASENAME}`,
    content: `importScripts('/${EXTENSION_COMPAT_SHIM_FILE}');\nimportScripts("./background.js");\n`
  })
  const swModule = buildExtensionServiceWorkerShim('bg/index.mjs', true)
  assert.deepEqual(swModule, {
    shimRelPath: `bg/${EXTENSION_SW_SHIM_BASENAME}`,
    content: `import '/${EXTENSION_COMPAT_SHIM_FILE}';\nimport "./index.mjs";\n`
  })
  assert.equal(buildExtensionServiceWorkerShim(`js/${EXTENSION_SW_SHIM_BASENAME}`, false), null)
  assert.equal(buildExtensionServiceWorkerShim('../escape.js', false), null)
  assert.match(EXTENSION_COMPAT_SHIM_SOURCE, /Object\.defineProperty\(c\.storage,\s*'sync'/)

  const manifest = {
    manifest_version: 3,
    name: 'Hover Zoom+',
    version: '1.2.0',
    background: { service_worker: 'js/background.js' },
    content_scripts: [
      { matches: ['<all_urls>'], js: ['js/common.js', 'js/hoverzoom.js'] },
      { matches: ['*://*.google.com/*'], js: ['js/pageHook.js'], world: 'MAIN' }
    ]
  }
  const hardened = hardenExtensionManifestForSurf(manifest, {
    injectCompatShim: true,
    serviceWorkerShimPath: swClassic.shimRelPath
  })
  assert.equal(hardened.background.service_worker, `js/${EXTENSION_SW_SHIM_BASENAME}`)
  assert.deepEqual(hardened.content_scripts[0].js, [
    EXTENSION_COMPAT_SHIM_FILE,
    'js/common.js',
    'js/hoverzoom.js'
  ])
  assert.deepEqual(hardened.content_scripts[1].js, ['js/pageHook.js'])

  // Idempotent on second pass
  const hardenedAgain = hardenExtensionManifestForSurf(hardened, {
    injectCompatShim: true,
    serviceWorkerShimPath: null
  })
  assert.deepEqual(hardenedAgain.content_scripts[0].js, hardened.content_scripts[0].js)
})

test('verifyCrx3Buffer cryptographically verifies valid RSA-SHA256 CRX3 and rejects tampering or ID mismatch', async () => {
  const { crxBytes, extensionId } = await buildSignedCrx3({
    'manifest.json': JSON.stringify({
      manifest_version: 3,
      name: 'Signed Test',
      version: '1.0.0'
    }),
    'content.js': 'console.log("ok")'
  })

  const verified = verifyCrx3Buffer(crxBytes, extensionId)
  assert.equal(verified.extensionId, extensionId)
  assert.equal(verified.verifiedProofCount, 1)
  assert.equal(verified.publicKeySha256Hex.length, 64)
  assert.ok(verified.publicKeyBase64.length > 100)
  assert.equal(
    createHash('sha256').update(Buffer.from(verified.publicKeyBase64, 'base64')).digest('hex'),
    verified.publicKeySha256Hex
  )

  // Tamper 1 byte near the end (inside ZIP payload) -> cryptographic verification MUST fail
  const tampered = Buffer.from(crxBytes)
  tampered[tampered.length - 5] ^= 0xff
  assert.throws(() => verifyCrx3Buffer(tampered, extensionId), /imza|doğrulama/i)

  // Wrong expected ID -> MUST fail
  const wrongId = extensionId.startsWith('a')
    ? 'b' + extensionId.slice(1)
    : 'a' + extensionId.slice(1)
  assert.throws(() => verifyCrx3Buffer(crxBytes, wrongId), /eşleşmedi/i)

  // Non-v3 CRX version -> MUST fail
  const v2 = Buffer.from(crxBytes)
  v2.writeUInt32LE(2, 4)
  assert.throws(() => verifyCrx3Buffer(v2), /CRX3/i)

  // Extract verified ZIP into temp dir
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nitorel-crx3-test-'))
  try {
    await extractVerifiedCrxZip(verified.zipBytes, tmpDir)
    const manifest = JSON.parse(fs.readFileSync(path.join(tmpDir, 'manifest.json'), 'utf8'))
    assert.equal(manifest.name, 'Signed Test')
    assert.equal(fs.readFileSync(path.join(tmpDir, 'content.js'), 'utf8'), 'console.log("ok")')
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('sanitizeZipEntryRelPath blocks directory traversal, absolute paths, and null bytes', () => {
  assert.equal(sanitizeZipEntryRelPath('icons/icon48.png'), path.normalize('icons/icon48.png'))
  assert.throws(() => sanitizeZipEntryRelPath('../escape.js'))
  assert.throws(() => sanitizeZipEntryRelPath('sub/../../escape.js'))
  assert.throws(() => sanitizeZipEntryRelPath('/etc/passwd'))
  assert.throws(() => sanitizeZipEntryRelPath('C:\\Windows\\system32\\cmd.exe'))
  assert.throws(() => sanitizeZipEntryRelPath('bad\0name.js'))
})

test('browser extensions registry supports upsert, flag updates, removal, normalization, and max cap', () => {
  let reg = createEmptyBrowserExtensionsRegistry()
  const sampleId = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
  reg = upsertBrowserExtension(reg, {
    id: sampleId,
    path: '/tmp/ext/a',
    name: 'Dark Reader',
    version: '4.9.100',
    manifestVersion: 3,
    source: 'webstore',
    sourceUrl: `https://chromewebstore.google.com/detail/${sampleId}`,
    enabled: true,
    pinned: true,
    permissions: ['storage', '<all_urls>'],
    installedAt: '2026-12-29T00:00:00.000Z'
  })

  assert.equal(reg.extensions.length, 1)
  reg = updateBrowserExtensionFlags(reg, sampleId, { enabled: false, pinned: false })
  assert.equal(reg.extensions[0].enabled, false)
  assert.equal(reg.extensions[0].pinned, false)

  // Normalization strips invalid entries and enforces MAX_BROWSER_EXTENSIONS
  const dirty = {
    version: 1,
    extensions: [
      ...reg.extensions,
      { id: 'bad-id', name: 'Invalid', installDir: '/tmp/bad' }
    ]
  }
  const clean = normalizeBrowserExtensionsRegistry(dirty)
  assert.equal(clean.extensions.length, 1)
  assert.equal(clean.extensions[0].id, sampleId)

  reg = removeBrowserExtensionEntry(clean, sampleId)
  assert.equal(reg.extensions.length, 0)
  assert.equal(MAX_BROWSER_EXTENSIONS, 30)
})

test('security and wiring invariants across main, preload, renderer, and isolated workspace boundary', () => {
  const manager = read('app/src/main/browserExtensions.ts')
  assert.match(manager, /allowFileAccess:\s*false/)
  assert.match(manager, /verifyCrx3Buffer/)
  assert.match(manager, /hardenExtensionManifestForSurf/)
  assert.match(manager, /inspectExtensionManifest/)
  assert.match(manager, /nitorel-cws-fetch/)
  assert.match(manager, /COMPAT_CHROME_PROD_VERSION/)
  assert.match(manager, /response\.status === 204/)
  assert.match(manager, /crxPublicKeyBase64:\s*verified\.publicKeyBase64/)
  assert.match(manager, /setupBrowserExtensionPopupBridgeIpc/)

  const ipc = read('app/src/main/ipcHandlers.ts')
  assert.match(ipc, /browser-extensions:install-webstore/)
  assert.match(ipc, /browser-extensions:open-action/)
  assert.match(ipc, /validateIPCSender\(event\)/)

  const preloadPopup = read('app/src/preload/extensionPopup.ts')
  assert.match(preloadPopup, /c\.tabs\.query\s*=/)
  assert.match(preloadPopup, /c\.windows\s*=/)
  assert.match(preloadPopup, /ext-popup:active-tab/)

  const toolbar = read('app/src/renderer/Core/components/NavigationBar/ExtensionsToolbar.svelte')
  assert.match(toolbar, /browserExtensionsInstallWebStore/)
  assert.match(toolbar, /Surf’e Ekle|Surf'e Ekle/)
  assert.match(toolbar, /revealOnError:\s*true/)

  const settings = read('app/src/renderer/Settings/Settings.svelte')
  assert.match(settings, /ChromeExtensionsSettings/)
  assert.match(settings, /id:\s*'extensions'/)

  // Workspace extensions isolation remains strictly preserved
  const wsManager = read('app/src/main/workspaceExtensions.ts')
  assert.doesNotMatch(wsManager, /persist:horizon/)

  // Performance & Desk stability invariants
  const configSrc = read('app/src/main/config.ts')
  assert.match(configSrc, /if\s*\(!configPath\s*&&\s*userConfig\)\s*\{\s*return userConfig/)
  assert.match(configSrc, /setUserConfig\(storedConfig as UserConfig,\s*resolvedPath\)/)

  const webcontentsPreload = read('app/src/preload/webcontents.ts')
  assert.doesNotMatch(webcontentsPreload, /addEventListener\('wheel'/)
})
