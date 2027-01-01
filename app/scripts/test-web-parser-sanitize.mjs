import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), 'utf8')

test('saved page HTML is not rewritten as text after it was sanitized', () => {
  const utils = read('../../packages/web-parser/src/utils.ts')
  const fn = /export const sanitizeAndMinifyHTML[\s\S]*?\n}\n/.exec(utils)?.[0]
  assert.ok(fn, 'sanitizeAndMinifyHTML is missing')
  // DOMPurify returns a tree, whitespace changes only text nodes, the browser writes the markup.
  assert.match(fn, /DOMPurify\.sanitize\(html, \{.*RETURN_DOM: true/)
  assert.match(fn, /NodeFilter\.SHOW_TEXT/)
  assert.match(fn, /return body\.innerHTML\.trim\(\)/)
  assert.doesNotMatch(fn, /innerHTML\s*=|innerHTML\.replace/)

  for (const file of ['extractors/dom.ts', 'sites/notion.ts']) {
    const source = read(`../../packages/web-parser/src/${file}`)
    assert.match(source, /sanitizeAndMinifyHTML\(/)
    assert.doesNotMatch(source, /minifyHTML\(/)
  }
  assert.doesNotMatch(read('../../packages/web-parser/package.json'), /html-minifier/)
})
