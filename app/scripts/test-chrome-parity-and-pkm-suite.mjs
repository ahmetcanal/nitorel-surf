import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'

const { formatMarkdownLink, rankOmniboxMatches } = await import(
  '../src/renderer/Core/components/NavigationBar/addressAutocomplete.ts'
)
const { buildChromeEditMenu } = await import('../src/main/pageMenuPolicy.ts')
const {
  canSleepTab,
  extractTabSleepHost,
  inspectTabLifecycle,
  isHostInSleepAllowlist,
  normalizeTabSleepAllowlist,
  toggleTabSleepAllowlist
} = await import('../../packages/services/src/lib/tabs/tabLifecycle.ts')
const { resolveAndroidUpdateStatus, resolveWindowsInstallerDownloadUrl } = await import(
  '../src/main/updateVersionPolicy.ts'
)
const { buildClipMarkdown } = await import('../src/main/nitorelClipFormat.ts')

const repoRoot = resolve(import.meta.dirname, '..', '..')

test('formatMarkdownLink escapes brackets and normalizes whitespace', () => {
  assert.equal(
    formatMarkdownLink('  Nitorel [Beta]\nDocs  ', 'https://nitorel.surf/docs'),
    '[Nitorel \\[Beta\\] Docs](https://nitorel.surf/docs)'
  )
  assert.equal(formatMarkdownLink('', 'https://example.com'), '[https://example.com](https://example.com)')
  assert.equal(formatMarkdownLink('No URL', ''), '')
})

test('rankOmniboxMatches matches titles & URLs across open tabs, bookmarks, and history', () => {
  const matches = rankOmniboxMatches('ajanda ka', {
    activeTabId: 't-active',
    openTabs: [
      { id: 't-active', title: 'Ajanda Kahve', url: 'https://paperora.com/active' },
      { id: 't-2', title: '2027 Keten Ajanda - Kahve', url: 'https://paperora.com/ajanda' }
    ],
    bookmarks: [
      { title: 'Kişisel Ajanda Kaynakları', url: 'https://nitorel.com/ajanda' },
      { title: 'Diğer', url: 'https://example.com/other' }
    ],
    historyEntries: [
      { title: 'Ajanda Kalemleri', url: 'https://shop.example/kalem' }
    ]
  })
  assert.equal(matches.length, 3)
  assert.deepEqual(
    matches.map((m) => m.kind),
    ['tab', 'bookmark', 'url']
  )
  assert.equal(matches[0].kind === 'tab' ? matches[0].tabId : null, 't-2')
})

test('buildChromeEditMenu includes Paste & Go when pasteAndGoLabel is supplied', () => {
  const base = {
    isEditable: true,
    selection: '',
    misspelledWord: '',
    suggestions: [],
    canUndo: false,
    canRedo: false,
    canCut: false,
    canCopy: false,
    canPaste: true,
    canDelete: false,
    canSelectAll: true
  }
  const withPasteAndGo = buildChromeEditMenu({
    ...base,
    pasteAndGoLabel: 'Yapıştır ve git'
  })
  const ids = withPasteAndGo.map((i) => i.id).filter(Boolean)
  assert.ok(ids.includes('paste-and-go'))
  const item = withPasteAndGo.find((i) => i.id === 'paste-and-go')
  assert.equal(item?.label, 'Yapıştır ve git')

  const withoutPasteAndGo = buildChromeEditMenu(base)
  assert.equal(
    withoutPasteAndGo.some((i) => i.id === 'paste-and-go'),
    false
  )
})

test('tab sleep allowlist normalizes hosts, toggles cleanly, and blocks sleeping', () => {
  assert.equal(extractTabSleepHost('https://www.Meet.Google.com/abc-def'), 'meet.google.com')
  assert.equal(extractTabSleepHost('surf://home'), null)

  const normalized = normalizeTabSleepAllowlist([
    'https://www.Mail.Google.com/mail/u/0',
    'mail.google.com',
    'invalid',
    'localhost'
  ])
  assert.deepEqual(normalized, ['mail.google.com', 'localhost'])

  assert.equal(isHostInSleepAllowlist('https://mail.google.com/inbox', normalized), true)
  assert.equal(isHostInSleepAllowlist('https://app.mail.google.com/inbox', normalized), true)
  assert.equal(isHostInSleepAllowlist('https://evilmail.google.com/', normalized), false)

  const added = toggleTabSleepAllowlist([], 'https://slack.com/client')
  assert.equal(added.exempt, true)
  assert.deepEqual(added.list, ['slack.com'])

  const removed = toggleTabSleepAllowlist(added.list, 'https://www.slack.com/')
  assert.equal(removed.exempt, false)
  assert.deepEqual(removed.list, [])

  const ordinary = {
    pinned: false,
    mounted: true,
    externalPage: true,
    protectedView: false,
    loading: false,
    mediaReported: false,
    formActivityObserved: false,
    mediaActivityObserved: false,
    pendingDownload: false,
    pendingAIWork: false,
    sleepAllowlisted: true
  }
  const report = inspectTabLifecycle({ state: 'background', idleMs: 3_600_000 }, ordinary)
  assert.ok(report.observedBlockers.includes('sleep-allowlisted'))
  const sleepResult = canSleepTab(
    { state: 'background', idleMs: 3_600_000 },
    ordinary,
    { enabled: true, idleMinutes: 15 }
  )
  assert.equal(sleepResult.canSleep, false)
  assert.ok(sleepResult.reasons.includes('sleep-allowlisted'))
})

test('updateVersionPolicy resolves Android updates and verified Windows installer URLs', () => {
  const androidUp = resolveAndroidUpdateStatus('0.1.17', 18, {
    android: {
      version: '0.1.18',
      versionCode: 19,
      url: 'https://github.com/ahmetcanal/nitorel-surf/releases/download/android-0.1.18/nitorel-surf-android-0.1.18.apk',
      notes: 'Yeni özellikler'
    }
  })
  assert.equal(androidUp.available, true)
  assert.equal(androidUp.latest, '0.1.18')

  const androidSame = resolveAndroidUpdateStatus('0.1.18', 19, {
    android: { version: '0.1.18', versionCode: 19 }
  })
  assert.equal(androidSame.available, false)

  assert.equal(
    resolveWindowsInstallerDownloadUrl('0.2.0-62'),
    'https://github.com/ahmetcanal/nitorel-surf/releases/download/0.2.0-62/Nitorel.Surf-0.2.0-62-setup.exe'
  )
  assert.equal(resolveWindowsInstallerDownloadUrl('../evil'), null)
})

test('buildClipMarkdown supports opt-in highlights and reading stats without breaking default output', () => {
  const clip = {
    url: 'https://ornek.com/yazi',
    title: 'Derin Okuma',
    author: 'Deniz',
    published: '2026-12-20',
    description: 'Özet',
    site: 'Örnek',
    image: '',
    wordCount: 440,
    content: 'Ana metin.',
    highlights: ['İlk önemli alıntı', 'İkinci vurgu']
  }

  const enriched = buildClipMarkdown(clip, {
    frontmatter: true,
    tags: 'okuma',
    created: '2026-12-28',
    includeReadingStats: true
  })
  assert.match(enriched, /word_count: 440/)
  assert.match(enriched, /reading_time_min: 2/)
  assert.match(enriched, /## Vurgular\n\n> İlk önemli alıntı\n\n> İkinci vurgu/)
})

test('desktop and Android wiring includes downloads controls, research archive search, and Android Phase 6 features', () => {
  const downloadsModal = readFileSync(
    resolve(repoRoot, 'app/src/renderer/Core/components/NavigationBar/DownloadsModal.svelte'),
    'utf8'
  )
  assert.match(downloadsModal, /pauseDownload/)
  assert.match(downloadsModal, /resumeDownload/)
  assert.match(downloadsModal, /retryDownload/)
  assert.match(downloadsModal, /startDownloadDrag/)

  const tabSearchModal = readFileSync(
    resolve(repoRoot, 'app/src/renderer/Core/components/NavigationBar/TabSearchModal.svelte'),
    'utf8'
  )
  assert.match(tabSearchModal, /listReadingList/)
  assert.match(tabSearchModal, /listWebHighlights/)

  const locationBar = readFileSync(
    resolve(repoRoot, 'app/src/renderer/Core/components/NavigationBar/LocationBar.svelte'),
    'utf8'
  )
  assert.match(locationBar, /setLocationBarEditing/)
  assert.match(locationBar, /onLocationBarPasteAndGo/)
  assert.match(locationBar, /Markdown bağlantısı kopyala/)
  assert.match(locationBar, /Sekmeye geç/)

  const manifest = readFileSync(
    resolve(repoRoot, 'android/app/src/main/AndroidManifest.xml'),
    'utf8'
  )
  assert.match(manifest, /android:supportsPictureInPicture="true"/)

  const mainActivity = readFileSync(
    resolve(repoRoot, 'android/app/src/main/java/com/nitorel/surf/MainActivity.kt'),
    'utf8'
  )
  assert.match(mainActivity, /onUserLeaveHint/)
  assert.match(mainActivity, /IMPORTANT_FOR_AUTOFILL_YES/)
  assert.match(mainActivity, /sync\.desktopTabs\(\)/)
  assert.match(mainActivity, /showSearchEnginePicker/)
  assert.match(mainActivity, /updateChecker\.check\(\)/)
})
