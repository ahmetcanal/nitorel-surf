import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  addAllowlistHost,
  isAdblockExempt,
  normalizeAllowlistHost,
  removeAllowlistHost,
  sanitizeAllowlistHosts
} from '../src/main/adblockAllowlist.ts'
import { escapeBookmarkHtml, exportBookmarksHtml } from '../src/main/bookmarkHtmlExport.ts'
import { parseBookmarksHtml } from '../src/main/bookmarkHtmlImport.ts'
import { resolveIncognitoAddress } from '../src/main/incognitoAddress.ts'
import {
  READER_ALLOWED_TAGS,
  READER_DROP_WITH_CONTENT_TAGS,
  escapeReaderText,
  estimateReadingMinutes,
  isSafeReaderUrl
} from '../src/main/readerSanitize.ts'

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

test('adblock user allowlist normalizes, deduplicates, and matches subdomains', () => {
  assert.equal(normalizeAllowlistHost('https://WWW.Example.com/page?a=1'), 'www.example.com')
  assert.equal(normalizeAllowlistHost('  ..ornek.com..  '), 'ornek.com')
  assert.equal(normalizeAllowlistHost('ornek.com:8080/test'), 'ornek.com')
  assert.equal(normalizeAllowlistHost('localhost'), null)
  assert.equal(normalizeAllowlistHost('bad..host.com'), null)
  assert.equal(normalizeAllowlistHost('not a host'), null)

  let list = addAllowlistHost([], 'https://Example.com/foo')
  list = addAllowlistHost(list, 'example.com')
  assert.deepEqual(list, ['example.com'])

  assert.equal(isAdblockExempt('https://ads.thirdparty.test/a.js', 'https://app.example.com/x', list), true)
  assert.equal(isAdblockExempt('https://ads.thirdparty.test/a.js', 'https://other.test/x', list), false)

  list = removeAllowlistHost(list, 'example.com')
  assert.deepEqual(list, [])
  assert.deepEqual(sanitizeAllowlistHosts(['A.COM', 'a.com', 123, '', 'b.org/x']), ['a.com', 'b.org'])
})

test('bookmark HTML export escapes entities safely and round-trips with importer', () => {
  assert.equal(
    escapeBookmarkHtml('<script>"a" & \'b\'</script>'),
    '&lt;script&gt;&quot;a&quot; &amp; &#39;b&#39;&lt;/script&gt;'
  )

  const snapshot = {
    version: 1,
    folders: [
      {
        id: 'f2',
        name: 'Dev & Docs',
        order: 1,
        createdAt: '2026-01-02T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z'
      },
      {
        id: 'f1',
        name: 'Haberler <TR>',
        order: 0,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z'
      }
    ],
    links: [
      {
        id: 'l1',
        folderId: 'f1',
        title: 'Nitorel & Surf',
        url: 'https://nitorel.surf/?a=1&b=2',
        order: 0,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z'
      },
      {
        id: 'l2',
        folderId: 'f2',
        title: 'Docs <v2>',
        url: 'https://nitorel.com/docs',
        order: 0,
        createdAt: '2026-01-02T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z'
      }
    ]
  }

  const html = exportBookmarksHtml(snapshot, 1700000000)
  assert.match(html, /<!DOCTYPE NETSCAPE-Bookmark-file-1>/)
  assert.doesNotMatch(html, /<TR>/)

  const parsed = parseBookmarksHtml(html, (u) => {
    try {
      const parsedUrl = new URL(u)
      return parsedUrl.protocol === 'https:' || parsedUrl.protocol === 'http:' ? parsedUrl.toString() : null
    } catch {
      return null
    }
  })

  assert.equal(parsed.children.length, 2)
  assert.equal(parsed.children[0].name, 'Haberler <TR>')
  assert.equal(parsed.children[0].links[0].title, 'Nitorel & Surf')
  assert.equal(parsed.children[0].links[0].url, 'https://nitorel.surf/?a=1&b=2')
  assert.equal(parsed.children[1].name, 'Dev & Docs')
  assert.equal(parsed.children[1].links[0].title, 'Docs <v2>')
})

test('incognito address resolver handles URLs, search queries, and rejects dangerous schemes', () => {
  assert.equal(resolveIncognitoAddress('https://nitorel.surf/gizlilik'), 'https://nitorel.surf/gizlilik')
  assert.equal(resolveIncognitoAddress('nitorel.surf'), 'https://nitorel.surf/')
  assert.equal(resolveIncognitoAddress('localhost:3000/api'), 'http://localhost:3000/api')
  assert.equal(
    resolveIncognitoAddress('nitorel tarayici', 'duckduckgo'),
    'https://duckduckgo.com/?q=nitorel%20tarayici'
  )
  assert.equal(resolveIncognitoAddress('javascript:alert(1)'), null)
  assert.equal(resolveIncognitoAddress('file:///etc/passwd'), null)
  assert.equal(resolveIncognitoAddress('data:text/html,<script>alert(1)</script>'), null)
  assert.equal(resolveIncognitoAddress('   '), null)
})

test('reader mode sanitize helpers reject unsafe URLs and keep dangerous tags out of allowlist', () => {
  assert.equal(escapeReaderText('<b>&"'), '&lt;b&gt;&amp;&quot;')
  assert.equal(isSafeReaderUrl('https://nitorel.surf/a'), true)
  assert.equal(isSafeReaderUrl('/relative/path'), true)
  assert.equal(isSafeReaderUrl('#heading'), true)
  assert.equal(isSafeReaderUrl('javascript:alert(1)'), false)
  assert.equal(isSafeReaderUrl('vbscript:msgbox(1)'), false)
  assert.equal(isSafeReaderUrl('data:text/html;base64,PHNjcmlwdD4=', true), false)
  assert.equal(isSafeReaderUrl('data:image/png;base64,AAAA', true), true)
  assert.equal(isSafeReaderUrl('data:image/png;base64,AAAA', false), false)

  assert.equal(estimateReadingMinutes(''), 1)
  assert.equal(estimateReadingMinutes('word '.repeat(600)), 3)

  const allowedSet = new Set(READER_ALLOWED_TAGS)
  for (const dangerous of READER_DROP_WITH_CONTENT_TAGS) {
    assert.equal(allowedSet.has(dangerous), false, `${dangerous} must not be allowed`)
  }
})

test('security and UI wiring invariants for browser completeness suite', () => {
  const permSource = read('../src/main/permissionHandler.ts')
  assert.match(permSource, /setDisplayMediaRequestHandler/)
  assert.match(permSource, /defaultId:\s*cancelIndex/)

  const ipcSource = read('../src/main/ipcHandlers.ts')
  for (const channel of [
    'privacyClearBrowsingData',
    'privacyListPermissions',
    'privacyRevokePermission',
    'privacyClearAllPermissions',
    'adblockSiteSetExempt',
    'downloadsList',
    'downloadCancel',
    'downloadShowInFolder',
    'downloadOpenFile',
    'downloadsClearFinished',
    'toggleReaderModeActive',
    'openIncognitoWindow'
  ]) {
    const re = new RegExp(`IPC_EVENTS_MAIN\\.${channel}\\.handle\\([\\s\\S]{0,120}validateIPCSender\\(event\\)`)
    assert.match(ipcSource, re, `${channel} must validate IPC sender`)
  }

  const coreSource = read('../src/renderer/Core/Core.svelte')
  assert.match(coreSource, /<DownloadsModal/)
  assert.match(coreSource, /<TabSearchModal/)

  const navSource = read('../src/renderer/Core/components/NavigationBar/NavigationBar.svelte')
  assert.match(navSource, /data-site-shield/)
  assert.match(navSource, /data-reader-mode-btn/)

  const settingsSource = read('../src/renderer/Settings/Settings.svelte')
  assert.match(settingsSource, /id:\s*'privacy'/)
  assert.match(settingsSource, /handleClearBrowsingData/)
  assert.match(settingsSource, /handleAddAllowlistDomain/)
  assert.match(settingsSource, /setSpellcheck/)

  const tabSource = read('../src/renderer/Core/components/Tabs/VerticalBaseTabItem.svelte')
  assert.match(tabSource, /Alttaki Sekmeleri Kapat/)
})
