import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const modal = readFileSync(
  new URL('../src/renderer/Core/components/NavigationBar/WorkspaceLockModal.svelte', import.meta.url),
  'utf8'
)
const css = modal.slice(modal.indexOf('<style>'), modal.indexOf('</style>'))
const rule = (selector) => {
  const start = css.indexOf(`\n  ${selector} {`)
  assert.ok(start >= 0, `${selector} rule missing`)
  return css.slice(start, css.indexOf('\n  }', start))
}

test('the lock dialog is centred despite the global margin reset', () => {
  // renderer/assets/style.css resets `* { margin: 0 }`, which removes the UA centring.
  const globalReset = readFileSync(new URL('../src/renderer/assets/style.css', import.meta.url), 'utf8')
  assert.match(globalReset, /\*\s*\{[^}]*margin:\s*0/)
  const dialog = rule('dialog')
  assert.match(dialog, /margin:\s*auto/)
  assert.match(dialog, /box-sizing:\s*border-box/)
  assert.match(dialog, /max-height:\s*min\(80vh, calc\(100vh - 32px\)\)/)
})

test('the save button stays in view when the dialog scrolls', () => {
  const footer = css.slice(css.lastIndexOf('\n  footer {'))
  assert.match(footer, /position:\s*sticky/)
  assert.match(footer, /bottom:\s*-20px/)
  assert.match(footer, /flex-wrap:\s*wrap/)
  assert.match(css, /footer button \{\s*white-space:\s*nowrap/)
})

test('an error or a focused field is never hidden behind the sticky button row', () => {
  assert.match(rule('dialog'), /scroll-padding-bottom:\s*\d+px/)
  const footer = modal.slice(modal.indexOf('<footer>'), modal.indexOf('</footer>'))
  assert.match(footer, /\{#if error\}<p class="footer-error" role="alert">\{error\}<\/p>\{\/if\}/)
  const form = modal.slice(modal.indexOf('<form'), modal.indexOf('<footer>'))
  assert.doesNotMatch(form, /role="alert">\{error\}/)
})
