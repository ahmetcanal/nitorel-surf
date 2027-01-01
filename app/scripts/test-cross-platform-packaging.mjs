import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

test('desktop platform build scripts avoid premature electron-builder publishing', () => {
  const appPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'app/package.json'), 'utf8'))
  assert.equal(appPkg.homepage, 'https://nitorel.surf')
  assert.ok(typeof appPkg.description === 'string' && appPkg.description.length >= 20)
  for (const scriptName of [
    'build:mac',
    'build:mac:x64',
    'build:mac:arm',
    'build:lin:x64',
    'build:lin:arm',
    'build:win:x64'
  ]) {
    assert.match(
      appPkg.scripts[scriptName] || '',
      /--publish never\b/,
      `${scriptName} must pass --publish never so GitHub Releases stays the single publisher`
    )
  }
})

test('release workflow builds Linux AppImage + deb and hashes all release artifacts', () => {
  const workflow = fs.readFileSync(path.join(ROOT, '.github/workflows/release.yml'), 'utf8')
  assert.match(workflow, /LINUX_TARGETS:\s*AppImage,deb/)
  assert.match(workflow, /app\/dist\/\*\.AppImage/)
  assert.match(workflow, /app\/dist\/\*\.deb/)
  assert.match(workflow, /app\/dist\/\*\.dmg/)
  assert.match(workflow, /app\/dist\/\*\.exe/)
  assert.match(workflow, /-name '\*\.deb'/)
  assert.match(workflow, /build\/\*\*\/\*\.deb/)
  assert.match(
    workflow,
    /target_commitish: \$\{\{ github\.sha \}\}/,
    'the release tag must point to the commit that was built'
  )
})

test('packaging names its release repository instead of reading it from .git/config', () => {
  const require = createRequire(import.meta.url)
  const config = require('../build/electron-builder-config.js')()
  assert.deepEqual(config.publish, {
    provider: 'github',
    owner: 'ahmetcanal',
    repo: 'nitorel-surf'
  })
})

test('packages ship the release backend and never the surf-backend-dev debug binary', () => {
  const require = createRequire(import.meta.url)
  const config = require('../build/electron-builder-config.js')()
  // Match with the minimatch that electron-builder itself uses.
  const builderRequire = createRequire(require.resolve('app-builder-lib/package.json'))
  const minimatchModule = builderRequire('minimatch')
  const minimatch = minimatchModule.minimatch ?? minimatchModule
  // The list must stay exclusions only: electron-builder then starts from every file, and no
  // later pattern can bring an excluded one back.
  assert.ok(config.files.every((pattern) => pattern.startsWith('!')))
  const excluded = (file) =>
    config.files.some((pattern) => minimatch(file, pattern.slice(1), { dot: true }))

  for (const ext of ['', '.exe']) {
    assert.equal(excluded(`resources/bin/surf-backend-dev${ext}`), true, `surf-backend-dev${ext}`)
    assert.equal(excluded(`resources/bin/surf-backend${ext}`), false, `surf-backend${ext}`)
  }

  // Leaving it out is safe only while the -dev name is limited to development builds.
  const main = fs.readFileSync(path.join(ROOT, 'app/src/main/index.ts'), 'utf8')
  assert.ok(main.includes("`surf-backend${isDev ? '-dev' : ''}${isWindows() ? '.exe' : ''}`"))
  const system = fs.readFileSync(path.join(ROOT, 'packages/utils/src/system/system.ts'), 'utf8')
  assert.match(system, /export const isDev = import\.meta\.env\.DEV\b/)
})

test('generate-winget-manifests emits valid machine-scope WinGet 1.6.0 manifests synced with version.json', () => {
  const versionJson = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'site/public/version.json'), 'utf8')
  )
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nitorel-winget-'))
  try {
    execFileSync(
      process.execPath,
      [path.join(ROOT, 'scripts/generate-winget-manifests.mjs'), tmpDir],
      { stdio: 'pipe' }
    )
    const versionYaml = fs.readFileSync(path.join(tmpDir, 'Nitorel.NitorelSurf.yaml'), 'utf8')
    const installerYaml = fs.readFileSync(
      path.join(tmpDir, 'Nitorel.NitorelSurf.installer.yaml'),
      'utf8'
    )
    const localeYaml = fs.readFileSync(
      path.join(tmpDir, 'Nitorel.NitorelSurf.locale.en-US.yaml'),
      'utf8'
    )

    assert.match(versionYaml, new RegExp(`PackageVersion: ${versionJson.windows.version}`))
    assert.match(installerYaml, /Scope: machine/)
    assert.match(installerYaml, /Silent: \/S/)
    assert.match(
      installerYaml,
      new RegExp(`InstallerSha256: ${versionJson.windows.sha256.toUpperCase()}`)
    )
    assert.match(localeYaml, /License: Apache-2\.0/)
    assert.match(localeYaml, /PackageUrl: https:\/\/nitorel\.surf/)
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})
