import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import {
  formatExternalProtocolLabel,
  resolveExternalRequestOrigin,
  validateExternalProtocolUrl
} from '../src/main/externalProtocolPolicy.ts'
import {
  DUMP_CAPTURE_TEXT_MAX,
  formatDumpCaptureText,
  parseDumpCaptureLists,
  sanitizeDumpListName
} from '../src/main/nitorelDumpPolicy.ts'

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

test('external protocol allowlist allows claude:// and other desktop OAuth apps while blocking unsafe schemes', () => {
  const claude = validateExternalProtocolUrl('claude://claude.ai/login?state=abc')
  assert.equal(claude.valid, true)
  if (claude.valid) {
    assert.equal(claude.protocol, 'claude:')
    assert.equal(formatExternalProtocolLabel(claude.protocol), 'Claude')
  }

  for (const ok of [
    'cursor://oauth/callback',
    'vscode://extension/auth',
    'obsidian://open?vault=main',
    'slack://open',
    'zoomus://zoom.us/join',
    'mailto:hello@example.com'
  ]) {
    assert.equal(validateExternalProtocolUrl(ok).valid, true, ok)
  }

  for (const bad of [
    '',
    undefined,
    'javascript:alert(1)',
    'file:///etc/passwd',
    'data:text/html,<script>',
    'http://example.com',
    'https://example.com',
    'surf://surf/notebook',
    'unknownapp://launch',
    `claude://x?p=${'a'.repeat(2100)}`,
    'claude://bad\ncontrol'
  ]) {
    assert.equal(validateExternalProtocolUrl(bad).valid, false, String(bad))
  }
})

test('external protocol origin resolves direct origin or falls back to host HTTP(S) origin', () => {
  assert.equal(
    resolveExternalRequestOrigin('https://claude.ai/login', 'https://other.example'),
    'https://claude.ai'
  )
  assert.equal(
    resolveExternalRequestOrigin('about:blank', 'https://claude.ai/login'),
    'https://claude.ai'
  )
  assert.equal(resolveExternalRequestOrigin('', 'https://claude.ai/login'), 'https://claude.ai')
  assert.equal(resolveExternalRequestOrigin('', 'file:///tmp/a.html'), null)
  assert.equal(resolveExternalRequestOrigin('null', 'surf://surf/notebook'), null)
})

test('mainWindow and permissionHandler wire external protocol consent for redirects and window.open', () => {
  const perm = read('../src/main/permissionHandler.ts')
  assert.match(perm, /openExternalProtocolWithConsent/)
  assert.match(perm, /validateExternalProtocolUrl/)
  const mainWin = read('../src/main/mainWindow.ts')
  assert.match(mainWin, /openExternalProtocolWithConsent/)
  const fnBody = mainWin.slice(mainWin.indexOf('function guestWindowOpenResponse'))
  assert.ok(fnBody.indexOf('isBlockedGuestPopup') < fnBody.indexOf('openExternalProtocolWithConsent'))
})

test('Dump list helpers validate names, parse capture options, and append [[list]] safely', () => {
  assert.equal(sanitizeDumpListName('  Okuma Listesi  '), 'Okuma Listesi')
  assert.equal(sanitizeDumpListName(''), null)
  assert.equal(sanitizeDumpListName('*'), null)
  assert.equal(sanitizeDumpListName('Çöp'), null)
  assert.equal(sanitizeDumpListName('bad[list]'), null)
  assert.equal(sanitizeDumpListName('line1\nline2'), null)

  assert.deepEqual(
    parseDumpCaptureLists({ lists: ['Genel', 'genel', '  Projeler ', 'çöp', '', 42, 'bad[x]'] }),
    ['Genel', 'Projeler']
  )
  assert.deepEqual(parseDumpCaptureLists(null), [])

  assert.equal(formatDumpCaptureText('Merhaba dünya'), 'Merhaba dünya')
  assert.equal(formatDumpCaptureText('Süt al', 'Alışveriş'), 'Süt al\n[[Alışveriş]]')
  // Does not duplicate existing [[list]] (Turkish case-insensitive).
  assert.equal(formatDumpCaptureText('Süt al [[alışveriş]]', 'ALIŞVERİŞ'), 'Süt al [[alışveriş]]')
  // Preserves [[list]] even when body exceeds max length.
  const long = formatDumpCaptureText('a'.repeat(DUMP_CAPTURE_TEXT_MAX + 50), 'Notlar')
  assert.ok(long.length <= DUMP_CAPTURE_TEXT_MAX)
  assert.ok(long.endsWith('\n[[Notlar]]'))
})

test('Agenda UI, Bridge, and Capture UI expose project creation, task creation, and Dump lists', () => {
  const bridge = read('../src/main/nitorelBridge.ts')
  assert.match(bridge, /export async function createMarksProject\(/)
  assert.match(bridge, /export async function getDumpCaptureOptions\(/)
  assert.match(bridge, /action:\s*'create_project'/)

  const agenda = read('../src/renderer/Core/components/Layout/MarksAgenda.svelte')
  assert.match(agenda, /data-agenda-new-project/)
  assert.match(agenda, /data-agenda-new-task/)
  assert.match(agenda, /data-agenda-project-form/)
  assert.match(agenda, /data-agenda-task-form/)

  const capture = read('../src/renderer/Resource/components/NitorelCapture.svelte')
  assert.match(capture, /data-dump-list-picker/)
  assert.match(capture, /nitorelDumpOptions/)
})

test('Android wires QR scanner, Marks project/task creation, and Dump list selection', () => {
  const manifest = read('../../android/app/src/main/AndroidManifest.xml')
  assert.match(manifest, /QrScannerActivity/)
  const gradle = read('../../android/app/build.gradle.kts')
  assert.match(gradle, /com\.google\.zxing:core:/)
  const marksPanel = read('../../android/app/src/main/java/com/nitorel/surf/MarksPanel.kt')
  assert.match(marksPanel, /showCreateProject/)
  assert.match(marksPanel, /showCreateTask/)
  const androidBridge = read('../../android/app/src/main/java/com/nitorel/surf/NitorelBridge.kt')
  assert.match(androidBridge, /fun createProject\(/)
  assert.match(androidBridge, /fun createTask\(/)
  assert.match(androidBridge, /fun dumpOptions\(/)
  assert.match(androidBridge, /fun withDumpList\(/)
})
