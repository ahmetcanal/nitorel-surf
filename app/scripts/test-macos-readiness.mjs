import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const { MACOS_UPDATE_FALLBACK_URL, resolvePlatformUpdateStatus } = await import(
  '../src/main/updateVersionPolicy.ts'
)

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')
const require = createRequire(import.meta.url)
const configPath = fileURLToPath(new URL('../build/electron-builder-config.js', import.meta.url))

/** The mac section with the given environment; the config reads it once, when it is loaded. */
const macConfig = (env) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      ['-e', `process.stdout.write(JSON.stringify(require(${JSON.stringify(configPath)})()))`],
      { env: { ...process.env, MAC_SIGN: '', APPLE_TEAM_ID: '', ...env }, encoding: 'utf8' }
    )
  )

test('macOS permission texts reach Info.plist and are in both languages', () => {
  const { extendInfo } = require(configPath)().mac
  // electron-builder merges this with Object.assign: an array would only add keys "0", "1"…
  assert.equal(Array.isArray(extendInfo), false)
  for (const key of [
    'NSCameraUsageDescription',
    'NSMicrophoneUsageDescription',
    'NSDocumentsFolderUsageDescription',
    'NSDownloadsFolderUsageDescription',
    'NSScreenCaptureUsageDescription'
  ]) {
    const [en, tr] = (extendInfo[key] ?? '').split(' · ')
    assert.ok(en?.length > 10 && tr?.length > 10, `${key} needs English and Turkish text`)
  }
})

test('macOS document types are plain files, not packages', () => {
  for (const assoc of require(configPath)().fileAssociations) {
    assert.notEqual(assoc.isPackage, true, assoc.ext)
  }
})

test('macOS builds are ad-hoc signed by default and notarized with MAC_SIGN', () => {
  const plain = macConfig({})
  assert.deepEqual(plain.mac.target, ['dmg'])
  assert.equal(plain.mac.identity, null)
  assert.equal(plain.mac.notarize, false)
  assert.equal(plain.forceCodeSigning, undefined)

  const signed = macConfig({
    MAC_SIGN: 'true',
    CSC_LINK: 'x',
    CSC_KEY_PASSWORD: 'x',
    APPLE_ID: 'x',
    APPLE_APP_SPECIFIC_PASSWORD: 'x',
    APPLE_TEAM_ID: 'TEAM123456'
  })
  assert.equal('identity' in signed.mac, false)
  assert.equal(signed.mac.hardenedRuntime, true)
  // electron-builder 26 reads the Apple team from APPLE_TEAM_ID.
  assert.equal(signed.mac.notarize, true)
  assert.equal(signed.forceCodeSigning, true)

  const afterPack = read('../build/afterpack.js')
  assert.ok(afterPack.indexOf("'codesign'") > afterPack.indexOf('await flipFuses'))
})

test('macOS entitlements exist and do not allow DYLD injection', () => {
  for (const flavor of ['dev', 'nightly', 'prod']) {
    const rel = `../build/resources/${flavor}/entitlements.mac.plist`
    assert.ok(existsSync(new URL(rel, import.meta.url)))
    const plist = read(rel)
    assert.match(plist, /com\.apple\.security\.cs\.allow-jit/)
    assert.doesNotMatch(plist, /allow-dyld-environment-variables|disable-library-validation/)
  }
})

test('workflows use macOS runners that still exist, each on its own architecture', () => {
  for (const file of ['release.yml', 'build_on_pr_label.yml']) {
    const workflow = read(`../../.github/workflows/${file}`)
    assert.doesNotMatch(workflow, /macos-1[1-4]\b/, `${file} names a retired runner image`)
    // The Rust backend is built for the runner's own architecture.
    assert.match(workflow, /macos-15\\",\\"architecture\\":\\"arm\\"[^}]*mac:arm/)
    assert.match(workflow, /macos-15-intel\\",\\"architecture\\":\\"x64\\"[^}]*mac:x64/)
  }
})

test('macOS updates follow only the macos section of version.json', () => {
  const other = {
    version: '0.2.0-99',
    windows: { version: '0.2.0-99', url: 'https://github.com/ahmetcanal/nitorel-surf/releases' }
  }
  const none = resolvePlatformUpdateStatus('0.2.0-75', other, 'darwin')
  assert.equal(none.available, false)
  assert.equal(none.channel, 'macos-dmg')
  assert.equal(none.url, MACOS_UPDATE_FALLBACK_URL)

  const sha256 = 'b'.repeat(64)
  const url = 'https://github.com/ahmetcanal/nitorel-surf/releases/tag/0.2.0-76'
  const found = resolvePlatformUpdateStatus(
    '0.2.0-75',
    { ...other, macos: { version: '0.2.0-76', url, sha256, notes: 'macOS' } },
    'darwin'
  )
  assert.equal(found.available, true)
  assert.equal(found.latest, '0.2.0-76')
  assert.equal(found.url, url)
  assert.equal(found.sha256, sha256)

  const untrusted = resolvePlatformUpdateStatus(
    '0.2.0-75',
    { macos: { version: '0.2.0-76', url: 'https://evil.example.com/surf.dmg' } },
    'darwin'
  )
  assert.equal(untrusted.url, MACOS_UPDATE_FALLBACK_URL)
})

test('files opened from Finder and the Dock icon reach the app', () => {
  const main = read('../src/main/index.ts')
  assert.match(
    main,
    /'open-file',\s*\(event,\s*filePath\)[\s\S]{0,300}extractLocalDocumentPaths\(\['', filePath\]\)[\s\S]{0,160}flushLocalDocuments\(\)/
  )
  assert.match(main, /canReopenMainWindow = \(\) => isMac\(\) \|\|/)
  assert.match(main, /'activate'[\s\S]{0,260}canReopenMainWindow\(\)/)
})
