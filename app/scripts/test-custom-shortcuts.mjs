import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assignableCombos, sanitizeShortcutOverrides, shortcutCombo, menuShortcutCombo, matchEditableShortcut } from '../src/shared/shortcutPolicy.ts'
const event = (key, mods = {}) => ({ key, control: false, meta: false, alt: false, shift: false, ...mods })
test('invalid, reserved and duplicate assignments are removed', () => {
  assert.deepEqual(sanitizeShortcutOverrides({ OPEN_HISTORY: 'CmdOrCtrl+Alt+Z', OPEN_DOWNLOADS: 'CmdOrCtrl+Alt+Z', OPEN_TAB_SEARCH: 'F1', unknown: 'CmdOrCtrl+Alt+X' }), { OPEN_HISTORY: 'CmdOrCtrl+Alt+Z' })
  assert.ok(!assignableCombos.includes('CmdOrCtrl+Shift+M'))
  assert.ok(!assignableCombos.includes('CmdOrCtrl+Alt+C'))
})
test('menu and page route share the configured combo; old default no longer routes', () => {
  const prefs = { OPEN_HISTORY: 'CmdOrCtrl+Alt+Z' }
  assert.equal(menuShortcutCombo('CmdOrCtrl+Y', prefs), 'CmdOrCtrl+Alt+Z')
  assert.equal(matchEditableShortcut(event('z', { control: true, alt: true }), prefs), 'OPEN_HISTORY')
  assert.equal(matchEditableShortcut(event('y', { control: true }), prefs), undefined)
  assert.equal(shortcutCombo('OPEN_HISTORY', {}), 'CmdOrCtrl+Y')
})
test('correct platform and exact modifiers', () => {
  assert.equal(matchEditableShortcut(event('y', { meta: true }), {}, true), 'OPEN_HISTORY')
  assert.equal(matchEditableShortcut(event('y', { control: true }), {}, true), undefined)
  assert.equal(matchEditableShortcut(event('y', { control: true, shift: true }), {}), undefined)
  assert.equal(matchEditableShortcut(event('!', { code: 'Digit1', control: true, shift: true }), {}), 'OPEN_SCREENSHOT')
  assert.equal(matchEditableShortcut(event('O', { control: true, shift: true }), {}), 'TOGGLE_TAB_ORIENTATION')
  assert.equal(matchEditableShortcut(event('o', { control: true, shift: true }), {}), 'TOGGLE_TAB_ORIENTATION')
  assert.equal(menuShortcutCombo('CmdOrCtrl+Shift+O', {}), 'CmdOrCtrl+Shift+O')
})
