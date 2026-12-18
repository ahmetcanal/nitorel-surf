import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  resolveSearchBang,
  sanitizeCustomSearchBangs
} from '../../packages/utils/src/browser/searchEngines.ts'
import { resolveIncognitoAddress } from '../src/main/incognitoAddress.ts'
import { isNewerPackageVersion, parsePackageVersion } from '../src/main/updateVersionPolicy.ts'
import {
  buildTranslateRequests,
  formatTranslationHttpError,
  parseDictChromeExTranslation,
  parseGtxTranslation,
  parseTranslationForEndpoint
} from '../src/main/translateParser.ts'
import {
  formatHighlightsAsMarkdown,
  normalizeHighlightUrl,
  sanitizeHighlightText
} from '../src/main/webHighlightsPolicy.ts'
import { buildExcerptFromText, normalizeReadingUrl } from '../src/main/readingListPolicy.ts'

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

test('search bangs resolve built-in and custom shortcuts while rejecting unsafe templates', () => {
  assert.equal(resolveSearchBang('@gh nitorel surf'), 'https://github.com/search?q=nitorel%20surf')
  assert.equal(
    resolveSearchBang('!yt lo-fi beats'),
    'https://www.youtube.com/results?search_query=lo-fi%20beats'
  )
  assert.equal(resolveSearchBang('@unknown query'), null)
  assert.equal(resolveSearchBang('plain query'), null)

  const custom = sanitizeCustomSearchBangs([
    { shortcut: '@doc', name: 'Docs', template: 'https://docs.example.com/?q=%s' },
    { shortcut: 'evil', name: 'Evil', template: 'javascript:alert(%s)' },
    { shortcut: 'noplaceholder', name: 'Bad', template: 'https://example.com/' }
  ])
  assert.equal(custom.length, 1)
  assert.equal(custom[0].shortcut, 'doc')
  assert.equal(resolveSearchBang('@doc svelte', custom), 'https://docs.example.com/?q=svelte')

  // Incognito also supports built-in bangs
  assert.equal(resolveIncognitoAddress('@arch hyprland'), 'https://wiki.archlinux.org/index.php?search=hyprland')
})

test('package version comparator handles Arch pkgrel and semver bumps accurately', () => {
  assert.deepEqual(parsePackageVersion('0.2.0-20'), { major: 0, minor: 2, patch: 0, pkgrel: 20 })
  assert.equal(isNewerPackageVersion('0.2.0-20', '0.2.0-21'), true)
  assert.equal(isNewerPackageVersion('0.2.0-20', '0.2.0-20'), false)
  assert.equal(isNewerPackageVersion('0.2.0-21', '0.2.0-20'), false)
  assert.equal(isNewerPackageVersion('0.2.0-20', '0.3.0-1'), true)
  assert.equal(isNewerPackageVersion('invalid', '0.2.0-21'), false)
})

test('translation parser, request builder, and error formatter handle gtx and fallback payloads', () => {
  const sample = [
    [
      ['Merhaba ', 'Hello ', null, null, 1],
      ['dünya!', 'world!', null, null, 1]
    ],
    null,
    'en'
  ]
  assert.deepEqual(parseGtxTranslation(sample), {
    translatedText: 'Merhaba dünya!',
    detectedSourceLang: 'en'
  })
  assert.equal(parseGtxTranslation(null), null)
  assert.equal(parseGtxTranslation([]), null)

  assert.deepEqual(parseDictChromeExTranslation([['En çok neyi geliştirmek istiyorsunuz?', 'en']]), {
    translatedText: 'En çok neyi geliştirmek istiyorsunuz?',
    detectedSourceLang: 'en'
  })
  assert.deepEqual(
    parseDictChromeExTranslation([
      ['Birinci. ', 'DE'],
      ['İkinci.', 'de']
    ]),
    {
      translatedText: 'Birinci. İkinci.',
      detectedSourceLang: 'de'
    }
  )
  assert.deepEqual(parseDictChromeExTranslation(['Yalnızca metin']), {
    translatedText: 'Yalnızca metin',
    detectedSourceLang: ''
  })
  assert.equal(parseDictChromeExTranslation([]), null)
  assert.equal(parseDictChromeExTranslation(null), null)

  assert.deepEqual(parseTranslationForEndpoint('gtx', sample), {
    translatedText: 'Merhaba dünya!',
    detectedSourceLang: 'en'
  })
  assert.deepEqual(parseTranslationForEndpoint('dict-chrome-ex', [['Tamam', 'en']]), {
    translatedText: 'Tamam',
    detectedSourceLang: 'en'
  })

  const requests = buildTranslateRequests('What do you most want to improve?', 'tr')
  assert.equal(requests.length, 2)
  assert.equal(requests[0].id, 'gtx')
  assert.equal(requests[1].id, 'dict-chrome-ex')
  for (const req of requests) {
    assert.equal(req.method, 'POST')
    assert.equal(req.headers['Content-Type'], 'application/x-www-form-urlencoded;charset=UTF-8')
    assert.doesNotMatch(req.url, /What|improve/)
    assert.equal(new URLSearchParams(req.body).get('q'), 'What do you most want to improve?')
  }

  assert.match(formatTranslationHttpError(429), /hız sınırı/)
  assert.match(formatTranslationHttpError(503), /ulaşılamadı/)
})

test('web highlights and offline reading list policies normalize URLs and format Markdown', () => {
  assert.equal(normalizeHighlightUrl('https://nitorel.surf/gizlilik#bolum'), 'https://nitorel.surf/gizlilik')
  assert.equal(normalizeHighlightUrl('file:///etc/passwd'), null)
  assert.equal(sanitizeHighlightText('  bir   iki\n üç  '), 'bir iki üç')

  const md = formatHighlightsAsMarkdown('https://nitorel.surf/', 'Nitorel Surf', [
    {
      id: '1',
      url: 'https://nitorel.surf/',
      normalizedUrl: 'https://nitorel.surf/',
      title: 'Nitorel Surf',
      text: 'Yerel öncelikli tarayıcı.',
      prefix: '',
      suffix: '',
      color: 'amber',
      createdAt: '2026-12-14T00:00:00.000Z'
    }
  ])
  assert.match(md, /# Nitorel Surf/)
  assert.match(md, /> Yerel öncelikli tarayıcı\./)

  assert.equal(normalizeReadingUrl('https://nitorel.com/makale#top'), 'https://nitorel.com/makale')
  assert.equal(normalizeReadingUrl('javascript:alert(1)'), null)
  assert.equal(buildExcerptFromText('a '.repeat(120), 20).length, 20)
})

test('version.json, IPC sender validation, and UI wiring invariants hold', () => {
  const versionData = JSON.parse(read('../../site/public/version.json'))
  assert.ok(parsePackageVersion(versionData.version))
  assert.match(versionData.url, /^https:\/\/nitorel\.surf/)

  const workerSource = read('../../site/src/worker.js')
  assert.match(workerSource, /'\/version\.json'/)

  const readingStore = read('../src/main/readingListStore.ts')
  assert.match(readingStore, /javascript:\s*false/)

  const ipcSource = read('../src/main/ipcHandlers.ts')
  for (const channel of [
    'capturePageScreenshot',
    'webHighlightsList',
    'webHighlightDelete',
    'webHighlightsExportMd',
    'readingListList',
    'readingListSaveActive',
    'readingListOpenOffline',
    'readingListToggleRead',
    'readingListDelete',
    'saveTabsCollection',
    'togglePipActive',
    'checkSurfUpdate'
  ]) {
    const re = new RegExp(`IPC_EVENTS_MAIN\\.${channel}\\.handle\\([\\s\\S]{0,200}validateIPCSender\\(event\\)`)
    assert.match(ipcSource, re, `${channel} must validate IPC sender`)
  }

  const navSource = read('../src/renderer/Core/components/NavigationBar/NavigationBar.svelte')
  assert.match(navSource, /data-screenshot-btn/)
  assert.match(navSource, /data-update-pill/)

  const coreSource = read('../src/renderer/Core/Core.svelte')
  assert.match(coreSource, /<ScreenshotModal/)
  assert.match(coreSource, /<ShortcutsModal/)
  assert.match(coreSource, /<ReadingListModal/)

  const tabsSource = read('../src/renderer/Core/components/Tabs/VerticalTabsList.svelte')
  assert.match(tabsSource, /data-save-tabs-collection/)

  const settingsSource = read('../src/renderer/Settings/Settings.svelte')
  assert.match(settingsSource, /setHttpsOnly/)
  assert.match(settingsSource, /setAutoTogglePip/)
  assert.match(settingsSource, /handleAddCustomBang/)

  // Isolated-world Shadow DOM buttons must use addEventListener, never IDL .onclick
  const readerSource = read('../src/main/readerMode.ts')
  assert.doesNotMatch(readerSource, /\.onclick\s*=/)
  assert.match(readerSource, /addEventListener\('click'/)

  const translateSource = read('../src/main/translateSelection.ts')
  assert.doesNotMatch(translateSource, /\.onclick\s*=/)
  assert.match(translateSource, /addEventListener\('click'/)
  assert.match(translateSource, /session\.fromPartition\('nitorel-translate', \{ cache: false \}\)/)
  assert.match(translateSource, /credentials: 'omit'/)
  assert.match(translateSource, /normalizeElectronUserAgent/)
  assert.match(translateSource, /setPermissionRequestHandler/)
  assert.doesNotMatch(translateSource, /\bawait fetch\(/)
})
