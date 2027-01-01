import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), 'utf8')

test('dialogs that open as a modal are centred despite the global margin reset', () => {
  for (const name of ['LanguageSetupModal', 'SiteCustomizationModal']) {
    const source = read(`../src/renderer/Core/components/NavigationBar/${name}.svelte`)
    assert.match(source, /-dialog \{\n(?: +\/\*.*\*\/\n)? {4}margin: auto;/, name)
  }
})
