import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createPointerSelectGuard } from '../src/renderer/Core/components/NavigationBar/commandPalette.ts'

const modal = readFileSync(
  new URL('../src/renderer/Core/components/NavigationBar/TabSearchModal.svelte', import.meta.url),
  'utf8'
)

test('a still cursor never selects a row, a moving one does', () => {
  const guard = createPointerSelectGuard()
  // Rows re-render under the cursor: Chromium sends events at the same position.
  assert.equal(guard.moved(100, 200), false, 'first event only records the position')
  assert.equal(guard.moved(100, 200), false)
  assert.equal(guard.moved(100, 203), true, 'a real move selects')
  guard.reset() // typing or arrow keys
  assert.equal(guard.moved(100, 203), false, 'after typing the next event only records again')
  assert.equal(guard.moved(120, 203), true)
})

test('typing restarts the selection at the best match and hover follows real moves only', () => {
  assert.doesNotMatch(modal, /onmouseenter=\{\(\) => \(selectedIndex = idx\)\}/)
  assert.match(modal, /onmousemove=\{\(e\) => \{\s*if \(pointerGuard\.moved\(e\.clientX, e\.clientY\)\) selectedIndex = idx/)
  const input = modal.slice(modal.indexOf('bind:value={query}'), modal.indexOf('/>', modal.indexOf('bind:value={query}')))
  assert.match(input, /oninput=\{\(\) => \{[\s\S]*selectedIndex = 0[\s\S]*pointerGuard\.reset\(\)/)
  const keys = modal.slice(modal.indexOf('function handleKeyDown'), modal.indexOf('</script>'))
  assert.equal((keys.match(/pointerGuard\.reset\(\)/g) ?? []).length, 2, 'arrow keys reset the guard')
  assert.match(keys, /const chosen = results\[selectedIndex\]/)
})
