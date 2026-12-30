#!/usr/bin/env node
/**
 * Generates WinGet singleton/multi-file manifests for Nitorel Surf from site/public/version.json.
 * Usage: node scripts/generate-winget-manifests.mjs [output-dir]
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const versionJson = JSON.parse(readFileSync(resolve(ROOT, 'site/public/version.json'), 'utf8'))
const win = versionJson.windows
if (!win?.version || !win?.sha256) {
  console.error('site/public/version.json must define windows.version and windows.sha256')
  process.exit(1)
}

const version = String(win.version).trim()
const sha256 = String(win.sha256).trim().toUpperCase()
const installerUrl = `https://github.com/ahmetcanal/nitorel-surf/releases/download/${version}/Nitorel.Surf-${version}-setup.exe`
const releaseUrl = `https://github.com/ahmetcanal/nitorel-surf/releases/tag/${version}`
const outDir = resolve(process.argv[2] || resolve(ROOT, 'packaging/winget', version))
mkdirSync(outDir, { recursive: true })

writeFileSync(
  resolve(outDir, 'Nitorel.NitorelSurf.yaml'),
  `# yaml-language-server: $schema=https://aka.ms/winget-manifest.version.1.6.0.schema.json
PackageIdentifier: Nitorel.NitorelSurf
PackageVersion: ${version}
DefaultLocale: en-US
ManifestType: version
ManifestVersion: 1.6.0
`
)

writeFileSync(
  resolve(outDir, 'Nitorel.NitorelSurf.installer.yaml'),
  `# yaml-language-server: $schema=https://aka.ms/winget-manifest.installer.1.6.0.schema.json
PackageIdentifier: Nitorel.NitorelSurf
PackageVersion: ${version}
InstallerType: nullsoft
Scope: machine
UpgradeBehavior: install
InstallerSwitches:
  Silent: /S
  SilentWithProgress: /S
Installers:
  - Architecture: x64
    InstallerUrl: ${installerUrl}
    InstallerSha256: ${sha256}
ManifestType: installer
ManifestVersion: 1.6.0
`
)

writeFileSync(
  resolve(outDir, 'Nitorel.NitorelSurf.locale.en-US.yaml'),
  `# yaml-language-server: $schema=https://aka.ms/winget-manifest.defaultLocale.1.6.0.schema.json
PackageIdentifier: Nitorel.NitorelSurf
PackageVersion: ${version}
PackageLocale: en-US
Publisher: Nitorel
PublisherUrl: https://nitorel.surf
PublisherSupportUrl: https://nitorel.surf/destek
PackageName: Nitorel Surf
PackageUrl: https://nitorel.surf
License: Apache-2.0
LicenseUrl: https://github.com/ahmetcanal/nitorel-surf/blob/main/LICENSE
ShortDescription: Local-first open-source PKM browser with Defuddle Markdown clipper, notebooks, and built-in privacy tools.
Tags:
  - browser
  - markdown
  - obsidian
  - open-source
  - pkm
  - privacy
ReleaseNotesUrl: ${releaseUrl}
ManifestType: defaultLocale
ManifestVersion: 1.6.0
`
)

console.log(`Generated WinGet manifests for Nitorel Surf ${version} in ${outDir}`)
