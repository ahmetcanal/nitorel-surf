import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import {
  buildSearchSuggestionUrl,
  parseGoogleSuggestions
} from '../src/main/searchSuggestionsPolicy.ts'
import {
  buildNitorelAppearanceCookieValue,
  buildNitorelThemeSyncScript,
  isNitorelThemeHost
} from '../src/main/nitorelThemeSyncPolicy.ts'
import {
  GEMINI_DEFAULT_MODEL,
  buildGeminiSummarizeRequest,
  buildLocalExtractiveSummary,
  formatGeminiHttpError,
  parseGeminiResponse,
  sanitizeGeminiApiKey
} from '../src/main/pageSummarizerPolicy.ts'
import {
  addCustomShortcut,
  normalizeDeskCustomization,
  removeCustomShortcut,
  resetDeskCustomization,
  sanitizeCustomShortcutUrl
} from '../src/shared/deskCustomization.ts'
import { isOAuthPopupUrl, shouldOpenAuthPopupWindow } from '../src/main/oauthPopupPolicy.ts'
import { applyChromeClientHintsForGoogle } from '../src/main/userAgent.ts'
import { ADBLOCK_ALLOWLIST, isAllowlistedHost } from '../src/main/adblockAllowlist.ts'

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

test('1. Search suggestions policy is opt-in, Google-only, and excludes URLs and bangs', () => {
  assert.equal(buildSearchSuggestionUrl('tren', 'google', false), null)
  assert.equal(buildSearchSuggestionUrl('tren', 'duckduckgo', true), null)
  assert.equal(buildSearchSuggestionUrl('https://nitorel.com', 'google', true), null)
  assert.equal(buildSearchSuggestionUrl('surf://notebook', 'google', true), null)
  assert.equal(buildSearchSuggestionUrl('@gh electron', 'google', true), null)
  assert.equal(buildSearchSuggestionUrl('localhost:3000', 'google', true), null)

  const url = buildSearchSuggestionUrl('tren bileti', 'google', true)
  assert.ok(url)
  assert.match(url, /^https:\/\/suggestqueries\.google\.com\/complete\/search\?client=firefox&hl=tr&q=tren%20bileti$/)

  assert.deepEqual(
    parseGoogleSuggestions(['tren', ['tren bileti', 'TREN BİLETİ', '  tren saatleri  ', '', 123]], 5),
    ['tren bileti', 'tren saatleri']
  )
  assert.deepEqual(parseGoogleSuggestions({ bad: true }), [])

  const loc = read('../src/renderer/Core/components/NavigationBar/LocationBar.svelte')
  assert.match(loc, /data-search-suggestions/)
  assert.match(loc, /getSearchSuggestions/)
  assert.match(loc, /dismissOnWindowClick=\{false\}/)
  assert.match(loc, /onReady=\{restoreInputFocusPreservingSelection\}/)
  const cap = read('../src/renderer/Resource/components/NitorelCapture.svelte')
  assert.match(cap, /data-capture-suggestions/)

  const overlayMgr = read('../../packages/services/src/lib/views/overlayManager.ts')
  assert.match(overlayMgr, /preserveFocus=1/)
  assert.match(overlayMgr, /waitForWrapperElement/)
  assert.match(overlayMgr, /preserveMainFocus/)

  const viewMgr = read('../src/main/viewManager.ts')
  assert.match(viewMgr, /restoreMainWindowFocus/)
  assert.match(viewMgr, /if \(opts\.overlayId && !extraOpts\)/)
  assert.match(viewMgr, /shouldPreserveMainFocus/)
})

test('2. Nitorel apps have open-in-new-tab buttons and sync theme with Nitorel Surf', () => {
  assert.equal(isNitorelThemeHost('https://dump.nitorel.com'), true)
  assert.equal(isNitorelThemeHost('https://marks.nitorel.com/app'), true)
  assert.equal(isNitorelThemeHost('https://day.nitorel.com/today'), true)
  assert.equal(isNitorelThemeHost('https://nitorel.com/profil'), true)
  assert.equal(isNitorelThemeHost('http://dump.nitorel.com'), false)
  assert.equal(isNitorelThemeHost('https://nitorel.com.evil.test'), false)

  assert.equal(buildNitorelAppearanceCookieValue('light'), 'kagit.0.m.1')
  assert.equal(buildNitorelAppearanceCookieValue('dark'), 'gece.0.m.1')
  assert.equal(buildNitorelAppearanceCookieValue('dark', 'sepya.25.l.0'), 'gece.25.l.0')
  assert.equal(buildNitorelAppearanceCookieValue('light', 'gece.15.s.1'), 'kagit.15.s.1')

  const script = buildNitorelThemeSyncScript('dark')
  assert.match(script, /"gece"/)
  assert.match(script, /nitorel-appearance/)

  const strip = read('../src/renderer/Resource/components/NitorelStrip.svelte')
  assert.match(strip, /data-nitorel-open-tab/)
  assert.match(strip, /openApp\(app\.id, app\.url, 'tab'\)/)

  const sidebar = read('../src/renderer/Core/components/Layout/AppSidebar.svelte')
  assert.match(sidebar, /data-sidebar-app-open-tab/)
  assert.match(sidebar, /data-sidebar-app-refresh/)
})

test('3. Right-click page summarizer uses header API key, parses Gemini output, and provides local fallback', () => {
  assert.equal(sanitizeGeminiApiKey('short'), null)
  assert.equal(sanitizeGeminiApiKey('has space inside key value 123456'), null)
  const validKey = 'AIzaSyTestKey1234567890abcdef'
  assert.equal(sanitizeGeminiApiKey(`  ${validKey}  `), validKey)

  const req = buildGeminiSummarizeRequest(validKey, GEMINI_DEFAULT_MODEL, {
    title: 'Nitorel Surf',
    url: 'https://nitorel.surf',
    content: 'Uzun bir landing sayfası metni burada yer alıyor.'
  })
  assert.equal(req.headers['x-goog-api-key'], validKey)
  assert.doesNotMatch(req.url, new RegExp(validKey))
  assert.match(req.url, /generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-2\.5-flash:generateContent$/)

  assert.equal(
    parseGeminiResponse({
      candidates: [{ content: { parts: [{ text: 'Ana fikir özeti.' }] } }]
    }),
    'Ana fikir özeti.'
  )
  assert.equal(parseGeminiResponse({}), null)
  assert.match(formatGeminiHttpError(401), /geçersiz veya yetkisiz/i)
  assert.match(formatGeminiHttpError(429), /sınır/i)

  const local = buildLocalExtractiveSummary({
    title: 'Örnek Makale',
    headings: ['Giriş', 'Sonuç'],
    content:
      'Bu uzun bir makalenin ilk anlamlı cümlesidir ve temel konuyu açıklar. İkinci cümle ise teknik ayrıntıları ve pratik faydaları özetler.'
  })
  assert.match(local, /Örnek Makale/)
  assert.match(local, /Giriş/)
  assert.match(local, /ilk anlamlı cümlesidir/)

  const ctx = read('../src/main/contextMenu.ts')
  assert.match(ctx, /Sayfayı Özetle \(AI\)/)
  assert.match(ctx, /Seçimi Özetle \(AI\)/)
  const settings = read('../src/renderer/Settings/Settings.svelte')
  assert.match(settings, /Sayfa Özeti \(Gemini AI\)/)
})

test('4. Library and Collection UI uses Turkish bookmark terminology', () => {
  const desk = read('../src/renderer/Resource/components/ResearchDeskLibrary.svelte')
  assert.match(desk, />Yer İmlerin</)
  assert.match(desk, /YER İMİ KLASÖRLERİ/)
  assert.match(desk, /AÇIK KLASÖR/)
  assert.match(desk, /YER İMLERİ \(/)
  assert.doesNotMatch(desk, />Kitaplığın</)
  assert.doesNotMatch(desk, /AÇIK KOLEKSİYON/)
  assert.doesNotMatch(desk, /SEKME KOLEKSİYONLARI/)

  const tree = read('../src/renderer/Core/components/Tabs/SidebarCollectionsTree.svelte')
  assert.match(tree, />Yer İmleri</)
})

test('5. Workspace customization normalizes toggles, validates custom shortcuts, and wires intro/gear buttons', () => {
  const defaults = normalizeDeskCustomization(undefined)
  assert.equal(defaults.toolbar_github, true)
  assert.equal(defaults.toolbar_feedcrumb, true)
  assert.equal(defaults.show_nitorel_apps, true)
  assert.deepEqual(defaults.custom_shortcuts, [])

  assert.equal(sanitizeCustomShortcutUrl('linear.app'), 'https://linear.app/')
  assert.equal(sanitizeCustomShortcutUrl('javascript:alert(1)'), null)
  assert.equal(sanitizeCustomShortcutUrl('file:///etc/passwd'), null)
  assert.equal(sanitizeCustomShortcutUrl('https://user:pass@example.com'), null)

  const added = addCustomShortcut(defaults, {
    name: 'Linear',
    url: 'linear.app',
    target: 'sidebar'
  })
  assert.equal(added.ok, true)
  if (added.ok) {
    assert.equal(added.next.custom_shortcuts.length, 1)
    assert.equal(added.next.custom_shortcuts[0].url, 'https://linear.app/')
    const removed = removeCustomShortcut(added.next, added.next.custom_shortcuts[0].id)
    assert.equal(removed.custom_shortcuts.length, 0)
  }

  const reset = resetDeskCustomization()
  assert.equal(reset.toolbar_github, true)
  assert.equal(reset.custom_shortcuts.length, 0)

  // Regression: Svelte 5 $state wraps nested objects/arrays in Proxy; normalizing & JSON-cloning
  // before Electron IPC must always produce a structuredClone-safe payload without DataCloneError.
  const proxied = new Proxy(
    {
      ...defaults,
      toolbar_github: false,
      visible_nitorel_apps: new Proxy({ ...defaults.visible_nitorel_apps }, {}),
      custom_shortcuts: new Proxy([], {})
    },
    {}
  )
  const plain = JSON.parse(JSON.stringify(normalizeDeskCustomization(proxied)))
  assert.deepEqual(structuredClone(plain), plain)
  assert.equal(plain.toolbar_github, false)

  const configSvc = read('../../packages/services/src/lib/config.ts')
  assert.match(configSvc, /JSON\.parse\(\s*JSON\.stringify\(/)
  const indexRoute = read('../src/renderer/Resource/routes/IndexRoute.svelte')
  assert.match(indexRoute, /JSON\.parse\(JSON\.stringify\(normalizeDeskCustomization\(next\)\)\)/)

  const strip = read('../src/renderer/Resource/components/NitorelStrip.svelte')
  assert.match(strip, /data-desk-intro-btn/)
  assert.match(strip, /data-desk-customize-btn/)
  assert.match(strip, /data-cust-toggle-github/)
  const nav = read('../src/renderer/Core/components/NavigationBar/NavigationBar.svelte')
  assert.match(nav, /deskConfig\.toolbar_github/)
  assert.match(nav, /data-custom-shortcut-id/)
})

test('6. AppSidebar removes stacked close X icon under window close button', () => {
  const sidebar = read('../src/renderer/Core/components/Layout/AppSidebar.svelte')
  assert.doesNotMatch(sidebar, /<Icon name="close"/)
  assert.match(sidebar, /data-sidebar-close/)
})

test('7. Google OAuth compatibility allowlists auth/Feedcrumb, aligns Chrome Client Hints, and preserves popup sessions', () => {
  assert.equal(isAllowlistedHost('accounts.google.com', ADBLOCK_ALLOWLIST), true)
  assert.equal(isAllowlistedHost('apis.google.com', ADBLOCK_ALLOWLIST), true)
  assert.equal(isAllowlistedHost('feedcrumb.secil.studio', ADBLOCK_ALLOWLIST), true)

  const hints = applyChromeClientHintsForGoogle(
    {
      'sec-ch-ua': '"Chromium";v="146", "Not-A.Brand";v="24"',
      'sec-ch-ua-full-version-list': '"Chromium";v="146.0.7680.178"'
    },
    '146.0.7680.178'
  )
  assert.match(String(hints['sec-ch-ua']), /"Google Chrome";v="146"/)
  assert.match(String(hints['sec-ch-ua-full-version-list']), /"Google Chrome";v="146\.0\.7680\.178"/)

  assert.equal(isOAuthPopupUrl('https://accounts.google.com/o/oauth2/v2/auth'), true)
  assert.equal(isOAuthPopupUrl('https://feedcrumb.secil.studio/api/auth/signin/google'), true)
  assert.equal(isOAuthPopupUrl('https://example.com/article'), false)
  assert.equal(
    shouldOpenAuthPopupWindow({
      url: 'https://accounts.google.com/o/oauth2/v2/auth',
      disposition: 'new-window',
      frameName: '',
      features: ''
    }),
    true
  )
  assert.equal(
    shouldOpenAuthPopupWindow({
      url: 'https://example.com/article',
      disposition: 'new-window',
      frameName: '',
      features: ''
    }),
    false
  )

  const mainWin = read('../src/main/mainWindow.ts')
  assert.match(mainWin, /session:\s*contents\.session/)
  assert.match(mainWin, /applyChromeClientHintsForGoogle/)
})
