import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { APP_THEME_PRESETS, DEFAULT_APP_THEME, normalizeAppTheme } from '../src/shared/themePresets.ts'
import {
  applyFullToolbarPreset,
  applyMinimalToolbarPreset,
  DEFAULT_DESK_CUSTOMIZATION,
  normalizeDeskCustomization
} from '../src/shared/deskCustomization.ts'
import {
  buildCustomSearchUrl,
  CUSTOM_SEARCH_ENGINE_KEY,
  getSearchSuggestionEngine,
  sanitizeCustomSearchUrl
} from '../../packages/utils/src/browser/searchEngines.ts'
import { httpsNavigationDecision } from '../src/main/httpsPolicy.ts'
import { ADBLOCK_ALLOWLIST, isAdblockExempt, isAllowlistedHost } from '../src/main/adblockAllowlist.ts'
import {
  buildOpenAIChatRequest,
  buildOpenAIEndpoint,
  formatOpenAIHttpError,
  OPENAI_COMPATIBLE_PRESETS,
  parseOpenAIChatResponse,
  parseOpenAIModelsResponse,
  sanitizeOpenAIApiKey,
  sanitizeOpenAIBaseUrl,
  sanitizeOpenAIModel
} from '../src/main/openaiCompatiblePolicy.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

test('1. Theme presets normalize cleanly and are wired into nitorel-theme.css and all renderers', () => {
  assert.equal(DEFAULT_APP_THEME, 'paper')
  assert.ok(APP_THEME_PRESETS.length >= 6)
  for (const preset of APP_THEME_PRESETS) {
    assert.equal(normalizeAppTheme(preset.id), preset.id)
    assert.ok(preset.labelTr && preset.labelEn)
  }
  assert.equal(normalizeAppTheme('NORD'), 'nord')
  assert.equal(normalizeAppTheme('unknown-theme'), 'paper')
  assert.equal(normalizeAppTheme(null), 'paper')

  const css = fs.readFileSync(path.join(ROOT, 'app/src/renderer/assets/nitorel-theme.css'), 'utf8')
  for (const id of ['snow', 'sepia', 'forest', 'ocean', 'nord', 'midnight']) {
    assert.match(css, new RegExp(`data-nitorel-theme='${id}'`))
  }

  for (const rel of [
    'app/src/renderer/Core/Core.svelte',
    'app/src/renderer/Settings/Settings.svelte',
    'app/src/renderer/Resource/Resource.svelte',
    'app/src/renderer/Overlay/Overlay.svelte'
  ]) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8')
    assert.match(
      src,
      /dataset\.nitorelTheme|applyThemeAppearanceToDocument/,
      `${rel} must sync data-nitorel-theme`
    )
  }
})

test('2. Custom search engine & local/LAN SearXNG validation and HTTPS-Only exemption', () => {
  assert.equal(
    sanitizeCustomSearchUrl('http://localhost:8080/search?q=%s'),
    'http://localhost:8080/search?q=%s'
  )
  assert.equal(
    sanitizeCustomSearchUrl('http://127.0.0.1:8888/search?q=%s'),
    'http://127.0.0.1:8888/search?q=%s'
  )
  assert.equal(
    sanitizeCustomSearchUrl('http://192.168.1.50:8080/search?q=%s'),
    'http://192.168.1.50:8080/search?q=%s'
  )
  assert.equal(
    sanitizeCustomSearchUrl('http://searx.local/search?q=%s'),
    'http://searx.local/search?q=%s'
  )
  assert.equal(
    sanitizeCustomSearchUrl('https://searx.example.com/search?q=%s'),
    'https://searx.example.com/search?q=%s'
  )

  // Reject remote plain HTTP, missing %s, credentials, and dangerous schemes
  assert.equal(sanitizeCustomSearchUrl('http://searx.example.com/search?q=%s'), null)
  assert.equal(sanitizeCustomSearchUrl('https://searx.example.com/search?q=test'), null)
  assert.equal(sanitizeCustomSearchUrl('http://user:pass@localhost:8080/search?q=%s'), null)
  assert.equal(sanitizeCustomSearchUrl('javascript:alert(%s)'), null)

  assert.equal(
    buildCustomSearchUrl('http://localhost:8080/search?q=%s', 'nitorel%20surf'),
    'http://localhost:8080/search?q=nitorel%20surf'
  )

  // Custom search engine never leaks keystrokes to Google suggestions
  assert.equal(
    getSearchSuggestionEngine({ search_engine: CUSTOM_SEARCH_ENGINE_KEY, search_suggestions: true }),
    null
  )

  // HTTPS-Only mode leaves local/LAN SearXNG GET navigations alone
  assert.deepEqual(httpsNavigationDecision('http://192.168.1.50:8080/search?q=test', 'GET'), {})
  assert.deepEqual(httpsNavigationDecision('http://searx.local/search?q=test', 'GET'), {})
})

test('3. OpenAI-compatible AI server policy validates URLs, builds requests, and parses responses', () => {
  assert.ok(OPENAI_COMPATIBLE_PRESETS.some((p) => p.id === 'ollama'))
  assert.ok(OPENAI_COMPATIBLE_PRESETS.some((p) => p.id === 'lmstudio'))

  assert.equal(sanitizeOpenAIBaseUrl('http://localhost:11434/v1/'), 'http://localhost:11434/v1')
  assert.equal(
    sanitizeOpenAIBaseUrl('http://localhost:11434/v1/chat/completions'),
    'http://localhost:11434/v1'
  )
  assert.equal(sanitizeOpenAIBaseUrl('http://192.168.1.20:1234/v1'), 'http://192.168.1.20:1234/v1')
  assert.equal(sanitizeOpenAIBaseUrl('https://openrouter.ai/api/v1'), 'https://openrouter.ai/api/v1')

  // Reject remote plain HTTP, credentials, query strings, and non-HTTP schemes
  assert.equal(sanitizeOpenAIBaseUrl('http://api.openai.com/v1'), null)
  assert.equal(sanitizeOpenAIBaseUrl('https://user:pass@api.openai.com/v1'), null)
  assert.equal(sanitizeOpenAIBaseUrl('https://api.openai.com/v1?foo=bar'), null)
  assert.equal(sanitizeOpenAIBaseUrl('file:///etc/passwd'), null)

  assert.equal(
    buildOpenAIEndpoint('http://localhost:11434', 'chat/completions'),
    'http://localhost:11434/v1/chat/completions'
  )
  assert.equal(
    buildOpenAIEndpoint('http://localhost:11434/v1', 'models'),
    'http://localhost:11434/v1/models'
  )
  assert.equal(
    buildOpenAIEndpoint('https://openrouter.ai/api/v1', 'chat/completions'),
    'https://openrouter.ai/api/v1/chat/completions'
  )

  assert.equal(sanitizeOpenAIModel('llama3.2'), 'llama3.2')
  assert.equal(sanitizeOpenAIModel(''), null)
  assert.equal(sanitizeOpenAIApiKey('sk-test-123456'), 'sk-test-123456')
  assert.equal(sanitizeOpenAIApiKey(''), null)

  const spec = buildOpenAIChatRequest({
    baseUrl: 'http://localhost:11434/v1',
    model: 'llama3.2',
    apiKey: 'sk-local-1234',
    messages: [{ role: 'user', content: 'Merhaba' }],
    context: { kind: 'page', title: 'Test', text: 'Sayfa metni' }
  })
  assert.equal(spec.url, 'http://localhost:11434/v1/chat/completions')
  assert.equal(spec.headers.authorization, 'Bearer sk-local-1234')
  const parsedBody = JSON.parse(spec.body)
  assert.equal(parsedBody.model, 'llama3.2')
  assert.equal(parsedBody.stream, false)
  assert.equal(parsedBody.messages[0].role, 'system')
  assert.ok(parsedBody.messages.some((m) => m.content.includes('Sayfa metni')))

  assert.equal(
    parseOpenAIChatResponse({ choices: [{ message: { content: '  Yanıt metni  ' } }] }),
    'Yanıt metni'
  )
  assert.equal(
    parseOpenAIChatResponse({
      choices: [{ message: { content: [{ type: 'text', text: 'Parça 1 ' }, { type: 'text', text: 'Parça 2' }] } }]
    }),
    'Parça 1 Parça 2'
  )
  assert.deepEqual(
    parseOpenAIModelsResponse({ data: [{ id: 'qwen2.5:7b' }, { id: 'llama3.2' }] }),
    ['llama3.2', 'qwen2.5:7b']
  )
  assert.match(formatOpenAIHttpError(401), /401/)
  assert.match(formatOpenAIHttpError(404), /404/)
})

test('4. Toolbar defaults stay cleaner and Minimal/Full presets toggle all optional buttons', () => {
  const defaults = normalizeDeskCustomization(undefined)
  assert.equal(DEFAULT_DESK_CUSTOMIZATION.toolbar_reader_mode, false)
  assert.equal(DEFAULT_DESK_CUSTOMIZATION.toolbar_screenshot, false)
  assert.equal(defaults.toolbar_reader_mode, false)
  assert.equal(defaults.toolbar_screenshot, false)
  assert.equal(defaults.toolbar_password_vault, true)
  assert.equal(defaults.toolbar_bookmarks_save, true)
  assert.equal(defaults.toolbar_extensions, true)

  const minimal = applyMinimalToolbarPreset(defaults)
  assert.equal(minimal.toolbar_reader_mode, false)
  assert.equal(minimal.toolbar_screenshot, false)
  assert.equal(minimal.toolbar_password_vault, false)
  assert.equal(minimal.toolbar_extensions, false)
  assert.equal(minimal.toolbar_github, false)
  assert.equal(minimal.toolbar_feedcrumb, false)
  assert.equal(minimal.toolbar_marks_writings, false)
  assert.equal(minimal.toolbar_agenda, false)
  assert.equal(minimal.toolbar_bookmarks_save, true)
  assert.equal(minimal.toolbar_nito, true)

  const full = applyFullToolbarPreset(minimal)
  assert.equal(full.toolbar_reader_mode, true)
  assert.equal(full.toolbar_screenshot, true)
  assert.equal(full.toolbar_password_vault, true)
  assert.equal(full.toolbar_extensions, true)
  assert.equal(full.toolbar_github, true)
})

test('5. kick.com and live-video.net are exempt from adblocker interference', () => {
  assert.equal(isAllowlistedHost('kick.com', ADBLOCK_ALLOWLIST), true)
  assert.equal(isAllowlistedHost('live-video.net', ADBLOCK_ALLOWLIST), true)
  assert.equal(isAllowlistedHost('evil-kick.com', ADBLOCK_ALLOWLIST), false)
  assert.equal(isAdblockExempt('https://kick.com/garydavid'), true)
  assert.equal(
    isAdblockExempt(
      'https://player.stats.live-video.net/',
      'https://kick.com/garydavid'
    ),
    true
  )
})

test('6. Overlay dismiss regression guard: popovers defer click listener and sync onDismiss state', () => {
  const managerSrc = fs.readFileSync(
    path.join(ROOT, 'packages/services/src/lib/views/overlayManager.ts'),
    'utf8'
  )
  assert.match(managerSrc, /armWindowClickDismiss/)
  assert.match(managerSrc, /onDismiss\?: \(\) => void/)
  assert.match(managerSrc, /ignore-click-outside/)

  const overlaySrc = fs.readFileSync(
    path.join(ROOT, 'app/src/renderer/Core/components/Overlays/Overlay.svelte'),
    'utf8'
  )
  assert.match(overlaySrc, /onDismiss/)

  const popoverSrc = fs.readFileSync(
    path.join(ROOT, 'app/src/renderer/Core/components/Overlays/OverlayPopover.svelte'),
    'utf8'
  )
  assert.match(popoverSrc, /onDismiss=\{\(\) => \(open = false\)\}/)

  const extSrc = fs.readFileSync(
    path.join(ROOT, 'app/src/renderer/Core/components/NavigationBar/ExtensionsToolbar.svelte'),
    'utf8'
  )
  assert.match(extSrc, /event\.stopPropagation\(\)/)
  assert.match(extSrc, /onDismiss=\{\(\) => \(popoverOpen = false\)\}/)

  const barSrc = fs.readFileSync(
    path.join(ROOT, 'app/src/renderer/Core/components/NavigationBar/BookmarksBar.svelte'),
    'utf8'
  )
  assert.match(barSrc, /onDismiss=\{\(\) => \(openFolderId = null\)\}/)
})

test('7. First-run WelcomeIntroModal is wired into Core, Home info panel, and Settings', () => {
  const coreSrc = fs.readFileSync(path.join(ROOT, 'app/src/renderer/Core/Core.svelte'), 'utf8')
  assert.match(coreSrc, /WelcomeIntroModal/)
  assert.match(coreSrc, /intro_completed/)

  const stripSrc = fs.readFileSync(
    path.join(ROOT, 'app/src/renderer/Resource/components/NitorelStrip.svelte'),
    'utf8'
  )
  assert.match(stripSrc, /data-desk-replay-tour/)

  const settingsSrc = fs.readFileSync(
    path.join(ROOT, 'app/src/renderer/Settings/Settings.svelte'),
    'utf8'
  )
  assert.match(settingsSrc, /data-settings-replay-intro/)
})

test('8. Middle-click closes tabs, sidebar buttons keep dark-mode contrast, and home Customize pill is labeled', () => {
  for (const rel of [
    'app/src/renderer/Core/components/Tabs/VerticalBaseTabItem.svelte',
    'app/src/renderer/Core/components/Tabs/TabItem.svelte',
    'app/src/renderer/Core/components/Tabs/TabItem/BaseTabItem.svelte',
    'app/src/renderer/Core/components/Tabs/TabItem/TabItem.svelte',
    'app/src/renderer/Core/components/Tabs/VerticalTabItem.svelte'
  ]) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8')
    assert.match(src, /onauxclick=/, `${rel} must support middle-click tab close`)
    assert.match(src, /button === 1|button !== 1/, `${rel} must check middle mouse button`)
  }

  const sidebarSrc = fs.readFileSync(
    path.join(ROOT, 'app/src/renderer/Core/components/Layout/AppSidebar.svelte'),
    'utf8'
  )
  assert.match(sidebarSrc, /color:\s*var\(--nt-ink/)

  const stripSrc = fs.readFileSync(
    path.join(ROOT, 'app/src/renderer/Resource/components/NitorelStrip.svelte'),
    'utf8'
  )
  assert.match(stripSrc, /Özelleştir/)
  assert.match(stripSrc, /Customize/)
})
