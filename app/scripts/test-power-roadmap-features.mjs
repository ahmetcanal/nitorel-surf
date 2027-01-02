import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  buildThemeBundle,
  normalizeAppFontPreset,
  normalizeReaderFontScale,
  parseThemeBundle,
  sanitizeAccentColor
} from '../src/shared/themePresets.ts'
import {
  SETTINGS_BUNDLE_SCHEMA,
  buildSettingsBundle,
  parseSettingsBundle
} from '../src/main/settingsBundlePolicy.ts'
import {
  buildMultiTabContextText,
  buildOpenAIChatRequest,
  parseOpenAISseLine,
  sanitizeAiProfileId,
  sanitizeAiProfileName
} from '../src/main/openaiCompatiblePolicy.ts'
import { formatCitation } from '../src/shared/citationFormat.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const readRel = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

test('theme accents, font presets, reader scale, and theme bundle export/import round-trip safely', () => {
  assert.equal(sanitizeAccentColor('#2563EB'), '#2563eb')
  assert.equal(sanitizeAccentColor('#abc'), '#aabbcc')
  assert.equal(sanitizeAccentColor('javascript:alert(1)'), '')
  assert.equal(normalizeAppFontPreset('serif'), 'serif')
  assert.equal(normalizeAppFontPreset('comic-sans'), 'default')
  assert.equal(normalizeReaderFontScale(1.12), 1.1)
  assert.equal(normalizeReaderFontScale('invalid'), 1)

  const exported = buildThemeBundle({
    app_style: 'dark',
    app_theme: 'nord',
    app_accent_color: '#0D9488',
    app_font_preset: 'mono',
    reader_font_scale: 1.25
  })
  assert.equal(exported.schema, 'nitorel-surf-theme-v1')
  assert.equal(exported.app_theme, 'nord')
  assert.equal(exported.app_accent_color, '#0d9488')
  assert.equal(exported.app_font_preset, 'mono')
  assert.equal(exported.reader_font_scale, 1.25)

  const imported = parseThemeBundle(JSON.stringify(exported))
  assert.deepEqual(imported, exported)
  assert.equal(parseThemeBundle('{"schema":"unknown"}'), null)
  assert.equal(parseThemeBundle('not-json'), null)
})

test('dotfiles settings bundle exports portable preferences and strips all secrets', () => {
  const bundle = buildSettingsBundle({
    app_language: 'en',
    app_style: 'dark',
    app_theme: 'ocean',
    app_accent_color: '#0284c7',
    app_font_preset: 'sans',
    reader_font_scale: 1.1,
    custom_search_url: 'http://localhost:8888/search?q=%s',
    custom_search_bangs: [
      { shortcut: '@sx', name: 'SearXNG', template: 'http://localhost:8888/search?q=%s' },
      { shortcut: 'bad', name: 'Bad', template: 'javascript:alert(%s)' }
    ],
    ai_profiles: [
      {
        id: 'ollama-local',
        name: 'Local Ollama',
        baseUrl: 'http://localhost:11434/v1',
        model: 'qwen2.5:7b',
        apiKey: 'sk-should-never-be-exported'
      }
    ],
    sync_auth_token: 'secret-token-must-not-export',
    password: 'super-secret-password',
    adblock_allowlist: ['Kick.com', 'kick.com']
  })

  assert.equal(bundle.schema, SETTINGS_BUNDLE_SCHEMA)
  const serialized = JSON.stringify(bundle)
  assert.ok(!serialized.includes('secret-token-must-not-export'))
  assert.ok(!serialized.includes('super-secret-password'))
  assert.ok(!serialized.includes('sk-should-never-be-exported'))
  assert.deepEqual(bundle.settings.adblock_allowlist, ['kick.com'])
  assert.equal(bundle.settings.custom_search_bangs.length, 1)
  assert.equal(bundle.settings.custom_search_bangs[0].shortcut, 'sx')
  assert.equal(bundle.settings.ai_profiles.length, 1)
  assert.equal('apiKey' in bundle.settings.ai_profiles[0], false)

  const parsed = parseSettingsBundle(serialized)
  assert.equal(parsed.ok, true)
  if (parsed.ok) {
    assert.equal(parsed.patch.app_theme, 'ocean')
    assert.equal(parsed.patch.app_font_preset, 'sans')
  }
  assert.equal(parseSettingsBundle('{"schema":"bad"}').ok, false)
})

test('OpenAI streaming SSE parser, profile sanitizers, and multi-tab synthesis builder work accurately', () => {
  assert.deepEqual(parseOpenAISseLine('data: {"choices":[{"delta":{"content":"Merhaba"}}]}'), {
    done: false,
    delta: 'Merhaba'
  })
  assert.deepEqual(parseOpenAISseLine('data: [DONE]'), { done: true, delta: '' })
  assert.deepEqual(parseOpenAISseLine(': keep-alive'), { done: false, delta: '' })

  const req = buildOpenAIChatRequest({
    baseUrl: 'http://localhost:11434/v1',
    model: 'llama3.2',
    messages: [{ role: 'user', content: 'Compare these tabs' }],
    context: { kind: 'multi-tab', text: '### [1] A\nfoo\n\n### [2] B\nbar' },
    stream: true
  })
  assert.equal(JSON.parse(req.body).stream, true)

  assert.equal(sanitizeAiProfileId('local_ollama-1'), 'local_ollama-1')
  assert.equal(sanitizeAiProfileId('bad id/../../'), null)
  assert.equal(sanitizeAiProfileName('  Local   Ollama  '), 'Local Ollama')

  const synth = buildMultiTabContextText(
    [
      { title: 'Tab A', url: 'https://a.example.com/1', text: 'Alpha '.repeat(400) },
      { title: 'Tab B', url: 'https://b.example.com/2', text: 'Beta '.repeat(400) },
      { title: 'Tab C', url: 'https://c.example.com/3', text: 'Gamma '.repeat(400) }
    ],
    2000
  )
  assert.equal(synth.includedCount, 3)
  assert.equal(synth.truncated, true)
  assert.ok(synth.text.length <= 2000)
  assert.ok(synth.text.includes('### [1] Tab A (a.example.com)'))
  assert.ok(synth.text.includes('### [3] Tab C (c.example.com)'))
})

test('shared Web + PDF citation formatter generates valid APA, BibTeX, and Markdown footnotes', () => {
  const apa = formatCitation('apa', {
    title: 'How to Take Smart Notes',
    author: 'Sönke Ahrens',
    published: '2022-04-01',
    url: 'https://example.com/smart-notes',
    quote: 'Writing is not what follows research, it is the medium of research.',
    pageNumber: 42,
    lang: 'en'
  })
  assert.equal(
    apa.split('\n').at(-1),
    'Sönke Ahrens (2022). How to Take Smart Notes. example.com. (p. 42). https://example.com/smart-notes'
  )

  const bib = formatCitation('bibtex', {
    title: 'Nitorel PKM Rehberi',
    author: 'Ahmet Canal',
    url: 'https://nitorel.surf/',
    pageNumber: 7,
    accessedDate: '2027-01-02',
    lang: 'tr'
  })
  assert.ok(bib.includes('@misc{ahmet2027,'))
  assert.ok(bib.includes('pages = {7},'))
  assert.ok(bib.includes('Erişim: 2027-01-02'))

  const note = formatCitation('footnote', {
    title: 'Local-First Software',
    url: 'https://inkandswitch.com/local-first/',
    quote: 'You own your data.',
    pageNumber: 3,
    accessedDate: '2027-01-02',
    lang: 'tr'
  })
  const noteLines = note.split('\n')
  assert.equal(noteLines[0], '> “You own your data.”[^1]')
  assert.equal(
    noteLines.at(-1),
    '[^1]: [Local-First Software](https://inkandswitch.com/local-first/) — inkandswitch.com · s. 3 · 2027-01-02'
  )
})

test('site worker, macOS swipe, broken-site recovery, PDF citations, and Command Palette wiring stay intact', () => {
  assert.match(readRel('site/src/worker.js'), /'\/version\.json':\s*\[versionJson,\s*'application\/json; charset=utf-8',\s*'no-cache'\]/)
  assert.match(readRel('app/src/main/mainWindow.ts'), /titleBarStyle:\s*isMac\(\)\s*\?\s*'hiddenInset'\s*:\s*'hidden'/)
  assert.match(readRel('app/src/main/mainWindow.ts'), /mainWindow\.on\('swipe'/)
  assert.match(readRel('app/src/renderer/Core/components/NavigationBar/NavigationBar.svelte'), /data-site-broken-recovery/)
  assert.match(readRel('app/src/renderer/Core/components/Layout/SurfCustomChat.svelte'), /data-ai-profile-switcher/)
  assert.match(readRel('app/src/renderer/Core/components/Layout/SurfCustomChat.svelte'), /aiCustomChatStream/)
  assert.match(readRel('app/src/renderer/Core/components/Layout/AppSidebar.svelte'), /data-multi-tab-synthesis-btn/)
  assert.match(readRel('app/src/renderer/PDF/components/Toolbar/Toolbar.svelte'), /data-pdf-cite-apa/)
  assert.match(readRel('app/src/renderer/PDF/components/Toolbar/Toolbar.svelte'), /data-pdf-cite-bibtex/)
  assert.match(readRel('app/src/renderer/PDF/components/Toolbar/Toolbar.svelte'), /data-pdf-cite-footnote/)
  assert.match(readRel('app/src/renderer/Core/Core.svelte'), /id: 'multi-tab-synthesis'/)
  assert.match(readRel('app/src/renderer/Core/Core.svelte'), /id: 'settings-bundle-export'/)
  assert.match(readRel('app/src/renderer/Settings/Settings.svelte'), /data-settings-vault-dotfiles-card/)
  assert.match(readRel('app/src/renderer/Settings/Settings.svelte'), /data-settings-ai-profiles/)
})
