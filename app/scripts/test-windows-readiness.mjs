import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire, registerHooks } from 'node:module'
import { test } from 'node:test'

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier.startsWith('./') &&
      context.parentURL?.includes('/src/main/') &&
      !specifier.endsWith('.ts')
    ) {
      return nextResolve(specifier + '.ts', context)
    }
    return nextResolve(specifier, context)
  }
})
const { extractLocalDocumentPaths } = await import('../src/main/localDocumentLaunch.ts')
hooks.deregister()

const { clipFileName } = await import('../src/main/nitorelClipFormat.ts')
const {
  LINUX_UPDATE_FALLBACK_URL,
  WINDOWS_UPDATE_FALLBACK_URL,
  resolvePlatformUpdateStatus,
  resolveWindowsGitHubReleaseStatus
} = await import('../src/main/updateVersionPolicy.ts')

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')
const require = createRequire(import.meta.url)

test('localDocumentLaunch handles Windows C:\\, D:/, UNC, file:///C:/ and relative paths', () => {
  const result = extractLocalDocumentPaths(
    [
      'C:\\Program Files\\Nitorel Surf\\Nitorel Surf.exe',
      '--allow-file-access-from-files',
      'https://nitorel.surf/rapor.pdf',
      'surf://surf/notebook',
      'C:\\Users\\ahmet\\Belgeler\\rapor.pdf',
      'D:/Notlar/plan.md',
      '\\\\fileserver\\share\\sunum.pdf',
      'file:///C:/Users/ahmet/Space%20Doc.pdf',
      'goreceli\\tablo.xlsx',
      'C:\\Users\\ahmet\\malware.exe'
    ],
    'C:\\Users\\ahmet\\Desktop',
    'win32'
  )

  assert.deepEqual(result, [
    'C:\\Users\\ahmet\\Belgeler\\rapor.pdf',
    'D:\\Notlar\\plan.md',
    '\\\\fileserver\\share\\sunum.pdf',
    'C:\\Users\\ahmet\\Space Doc.pdf',
    'C:\\Users\\ahmet\\Desktop\\goreceli\\tablo.xlsx'
  ])
})

test('clipFileName sanitizes all Windows forbidden chars, trailing dots, and reserved device names', () => {
  assert.equal(clipFileName('Plan <2026>: "Windows" / \\ | ? *'), 'Plan -2026-- -Windows')
  assert.equal(clipFileName('CON'), 'CON-not')
  assert.equal(clipFileName('nul'), 'nul-not')
  assert.equal(clipFileName('COM1'), 'COM1-not')
  assert.equal(clipFileName('lpt9.backup'), 'lpt9.backup-not')

  // Slicing at 100 chars must never leave a trailing dot or space (invalid on NTFS)
  const longWithDotAt100 = `${'a'.repeat(99)}.extra`
  const cleaned = clipFileName(longWithDotAt100)
  assert.ok(!cleaned.endsWith('.'), `trailing dot remained: ${cleaned}`)
  assert.ok(!cleaned.endsWith(' '), `trailing space remained: ${cleaned}`)
  assert.equal(cleaned.length, 99)
})

test('updateVersionPolicy cleanly separates Linux pacman and Windows GitHub Releases channels', () => {
  const linuxPayload = {
    version: '0.2.0-34',
    url: 'https://nitorel.surf/#kurulum',
    notes: 'Linux Arch paketi'
  }

  // On Linux, compares pkgrel and uses pacman -Syu
  const linuxStatus = resolvePlatformUpdateStatus('0.2.0-33', linuxPayload, 'linux')
  assert.equal(linuxStatus.available, true)
  assert.equal(linuxStatus.channel, 'pacman')
  assert.equal(linuxStatus.installHint, 'pacman -Syu')
  assert.equal(linuxStatus.url, LINUX_UPDATE_FALLBACK_URL)

  // On Windows, a Linux-only version.json must NOT trigger a false update banner
  const winNoSection = resolvePlatformUpdateStatus('0.2.0', linuxPayload, 'win32')
  assert.equal(winNoSection.available, false)
  assert.equal(winNoSection.channel, 'windows-installer')
  assert.equal(winNoSection.installHint, 'GitHub Releases (.exe)')
  assert.equal(winNoSection.url, WINDOWS_UPDATE_FALLBACK_URL)

  // On Windows with a published windows block, validates GitHub Releases URL and SHA256
  const validSha = 'a'.repeat(64)
  const winPublished = resolvePlatformUpdateStatus(
    '0.2.0',
    {
      ...linuxPayload,
      windows: {
        version: '0.2.1',
        url: 'https://github.com/chaoticbrainst-stack/nitorel-surf/releases/tag/v0.2.1',
        sha256: validSha,
        notes: 'Windows Önizleme'
      }
    },
    'win32'
  )
  assert.equal(winPublished.available, true)
  assert.equal(winPublished.latest, '0.2.1')
  assert.equal(winPublished.sha256, validSha)
  assert.match(
    winPublished.url,
    /^https:\/\/github\.com\/chaoticbrainst-stack\/nitorel-surf\/releases/
  )

  // Untrusted Windows URL falls back to official GitHub Releases
  const winBadUrl = resolvePlatformUpdateStatus(
    '0.2.0',
    {
      windows: {
        version: '0.2.1',
        url: 'https://evil.example.com/setup.exe',
        sha256: 'not-a-sha'
      }
    },
    'win32'
  )
  assert.equal(winBadUrl.url, WINDOWS_UPDATE_FALLBACK_URL)
  assert.equal(winBadUrl.sha256, undefined)
})

test('Windows packaging config, AppUserModelId, safe build script, and release workflow are ready', () => {
  const indexSrc = read('../src/main/index.ts')
  assert.match(indexSrc, /app\.setAppUserModelId\(['"]com\.nitorel\.surf['"]\)/)

  const getBuilderConfig = require('../build/electron-builder-config.js')
  const cfg = getBuilderConfig()
  assert.equal(cfg.appId, 'com.nitorel.surf')
  assert.deepEqual(cfg.win.target, ['nsis'])
  assert.equal(cfg.nsis.include, 'build/installer.nsh')
  assert.ok(
    cfg.fileAssociations.some((assoc) => assoc.ext === 'pdf'),
    'electron-builder-config.js must register .pdf file association'
  )
  assert.ok(
    cfg.fileAssociations.some((assoc) => assoc.ext === 'html'),
    'electron-builder-config.js must preserve .html file association'
  )
  assert.ok(
    existsSync(new URL('../build/resources/prod/icon.ico', import.meta.url)),
    'Windows prod icon.ico must exist'
  )

  const appPkg = JSON.parse(read('../package.json'))
  assert.match(appPkg.scripts['build:win:x64'], /--publish never\b/)
  assert.doesNotMatch(appPkg.scripts['build:win:x64'], /--publish always\b/)

  const releaseYml = read('../../.github/workflows/release.yml')
  assert.match(releaseYml, /windows-latest/)
  assert.match(releaseYml, /cargo-about\*/)
  assert.match(releaseYml, /SHA256SUMS\.txt/)

  const installerNsh = read('../build/installer.nsh')
  assert.doesNotMatch(
    installerNsh,
    /NSISdl::download/,
    'installer.nsh must not use HTTP-only NSISdl::download for HTTPS vc_redist URL'
  )
  assert.doesNotMatch(
    installerNsh,
    /VisualStudio\\14\.40\\/,
    'installer.nsh must query the real 14.0 VC runtime registry key, not 14.40'
  )
  assert.match(installerNsh, /SetRegView 64/)
  assert.match(installerNsh, /SOFTWARE\\Microsoft\\VisualStudio\\14\.0\\VC\\Runtimes\\x64/)
  assert.match(installerNsh, /curl\.exe/)
  assert.match(installerNsh, /\$R1 == 1638/)
})

test('horizontal tabs and + buttons avoid opaque shadow artifacts and use crisp SVG icons', () => {
  const baseTab = read('../src/renderer/Core/components/Tabs/TabItem/BaseTabItem.svelte')
  const legacyTab = read('../src/renderer/Core/components/Tabs/TabItem/TabItem.svelte')
  assert.doesNotMatch(baseTab, /0 12px 5px 0 light-dark\(#4c4842/)
  assert.doesNotMatch(baseTab, /0 1px 1px 0 light-dark\(#1b1712/)
  assert.doesNotMatch(legacyTab, /var\(--tab-shadow-base,\s*#4c4842\)/)

  const tabsList = read('../src/renderer/Core/components/Tabs/TabsList/TabsList.svelte')
  assert.match(tabsList, /class="horizontal-add-tab-btn"/)
  assert.match(tabsList, /ResizeObserver/)
  assert.match(tabsList, /viewBox="0 0 16 16"/)

  const verticalList = read('../src/renderer/Core/components/Tabs/VerticalTabsList.svelte')
  assert.match(verticalList, /class="new-tab-plus"[\s\S]*?<svg/)

  const saveState = read('../src/renderer/Core/components/NavigationBar/SaveState.svelte')
  assert.match(saveState, /class="nitorel-save"[\s\S]*?<svg/)
})

test('cross-platform update indicator covers Windows GitHub fallback, NavigationBar, and Settings', () => {
  const validRelease = {
    tag_name: '0.2.0-35',
    name: 'Nitorel Surf 0.2.0-35',
    draft: false,
    prerelease: false,
    html_url: 'https://github.com/chaoticbrainst-stack/nitorel-surf/releases/tag/0.2.0-35',
    assets: [
      {
        browser_download_url:
          'https://github.com/chaoticbrainst-stack/nitorel-surf/releases/download/0.2.0-35/Nitorel.Surf-0.2.0-35-setup.exe'
      }
    ]
  }

  const winAvailable = resolveWindowsGitHubReleaseStatus('0.2.0-34', validRelease)
  assert.equal(winAvailable.available, true)
  assert.equal(winAvailable.latest, '0.2.0-35')
  assert.equal(winAvailable.channel, 'windows-installer')
  assert.equal(winAvailable.installHint, 'GitHub Releases (.exe)')
  assert.equal(winAvailable.url, validRelease.html_url)

  // Already up to date
  assert.equal(resolveWindowsGitHubReleaseStatus('0.2.0-35', validRelease).available, false)

  // Prerelease / draft / no-.exe releases must NOT trigger stable update indicators
  assert.equal(
    resolveWindowsGitHubReleaseStatus('0.2.0-34', { ...validRelease, prerelease: true }).available,
    false
  )
  assert.equal(
    resolveWindowsGitHubReleaseStatus('0.2.0-34', { ...validRelease, draft: true }).available,
    false
  )
  assert.equal(
    resolveWindowsGitHubReleaseStatus('0.2.0-34', {
      ...validRelease,
      assets: [
        {
          browser_download_url:
            'https://github.com/chaoticbrainst-stack/nitorel-surf/releases/download/0.2.0-35/SHA256SUMS.txt'
        }
      ]
    }).available,
    false
  )

  const checkerSrc = read('../src/main/updateChecker.ts')
  assert.match(checkerSrc, /CACHE_TTL_MS/)
  assert.match(checkerSrc, /cache:\s*['"]no-store['"]/)
  assert.match(checkerSrc, /resolveWindowsGitHubReleaseStatus/)

  const navSrc = read('../src/renderer/Core/components/NavigationBar/NavigationBar.svelte')
  assert.match(navSrc, /data-update-pill/)
  assert.match(navSrc, /data-update-compact/)
  assert.match(navSrc, /update-dot/)
  assert.match(navSrc, /UPDATE_RECHECK_INTERVAL_MS/)
  assert.match(navSrc, /Windows kurucusunu/)
  assert.match(navSrc, /pacman -Syu/)

  const settingsSrc = read('../src/renderer/Settings/Settings.svelte')
  assert.match(settingsSrc, /data-settings-update-indicator/)
  assert.match(settingsSrc, /data-settings-update-banner/)
  assert.match(settingsSrc, /Güncellemeleri kontrol et/)
  assert.match(settingsSrc, /Windows kurucusunu indir/)
  assert.match(settingsSrc, /pacman -Syu/)
})
