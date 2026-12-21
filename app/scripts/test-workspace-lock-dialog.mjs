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
  // The inset follows the button row's measured height, so a wrapped row is covered too.
  assert.match(rule('dialog'), /scroll-padding-bottom:\s*var\(--footer-inset, \d+px\)/)
  assert.match(modal, /new ResizeObserver\(sync\)[\s\S]*?observer\.observe\(footer\)/)
  assert.match(modal, /setProperty\('--footer-inset', `\$\{footer\.offsetHeight \+ \d+\}px`\)/)
  // The error stays out of the sticky row, so it never grows over a field, and scrolls into view.
  const footer = modal.slice(modal.indexOf('<footer bind:this={footerEl}>'), modal.indexOf('</footer>'))
  assert.doesNotMatch(footer, /\{error\}/)
  assert.match(modal, /\{#if error\}<p bind:this=\{errorEl\} role="alert">\{error\}<\/p>\{\/if\}\s*<footer/)
  assert.match(modal, /errorEl\?\.scrollIntoView\(\{ block: 'nearest' \}\)/)
  // When the row grows, the inset is updated first and the error and focused field scroll again.
  assert.match(modal, /const sync = \(\) => \{\s*panel\.style\.setProperty\('--footer-inset'[^\n]*\n\s*keepClearOfFooter\(\)/)
  assert.match(modal, /focused\.scrollIntoView\(\{ block: 'nearest' \}\)/)
  assert.match(modal, /if \(error && errorEl\) keepClearOfFooter\(\)/)
})

test('the dialog stays in front when the command palette closes as it opens', () => {
  // The palette's showViews re-activates the tab after this dialog's hideAll; any view
  // activated while the dialog is open is hidden again, and the listener ends with it.
  assert.match(
    modal,
    /viewManager\.on\(ViewManagerEmitterNames\.ACTIVATED, \(\) => \{\s*if \(alive\) void viewManager\.hideAll\(\)/
  )
  const cleanup = modal.slice(modal.indexOf('return () => {'))
  assert.match(cleanup, /alive = false\s*stopHidingActivated\(\)[\s\S]*?void viewManager\.showViews\(\)/)
})
