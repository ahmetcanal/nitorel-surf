import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { addNotices } from '../plugins/rust-license.ts'
import { parseLicenses } from '../src/renderer/Settings/licenses.ts'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const crate = (name, license, text) =>
  `Name: ${name}\nVersion: 1.0.0\nLicense: ${license}\nDescription: d\nLicense Copyright:\n===\n\n${text}\n\n---\n\n`

test('a license text that contains dashed lines is kept whole', () => {
  const [a, b] = parseLicenses(
    crate('a', 'MIT', 'first\n---------\nsecond') + crate('b', 'ISC', 'other')
  )
  assert.equal(a.text, 'first\n---------\nsecond')
  assert.equal(b.text, 'other')
})

test('a package listed under two licenses keeps both texts, a repeated one appears once', () => {
  const list = parseLicenses(
    crate('a', 'MIT OR Zlib', 'mit text') +
      crate('a', 'MIT OR Zlib', 'zlib text') +
      crate('a', 'MIT OR Zlib', 'mit text')
  )
  assert.equal(list.length, 1)
  assert.equal(list[0].text, 'mit text\n\nzlib text')
})

test('NOTICE files are added to Apache crates only, also with Windows line endings', () => {
  const raw = crate('apache', 'Apache-2.0', 'apache text') + crate('mit', 'MIT', 'mit text')
  const asked = []
  const out = addNotices(raw.replace(/\n/g, '\r\n'), (name, version) => {
    asked.push(`${name}@${version}`)
    return 'the notice\r\n---\r\nmore'
  })
  assert.deepEqual(asked, ['apache@1.0.0'])
  assert.ok(!out.includes('\r'))
  // The bundled file is several lists after each other, so the end must separate too.
  const list = parseLicenses(`${out}\n${crate('next', 'MIT', 'next text')}`)
  assert.deepEqual(
    list.map((l) => l.name),
    ['apache', 'mit', 'next']
  )
  assert.match(list[0].text, /^apache text\n\nNotice:\n\nthe notice\n---\nmore$/)
  assert.equal(list[1].text, 'mit text')
})

test('the bundled lists are joined with a separator, so no package runs into the one before', () => {
  assert.match(read('../plugins/license.ts'), /separator: '\\n---\\n\\n'/)
  const open = crate('last', 'MIT', 'last text').replace(/\n\n---\n\n$/, '')
  for (const list of [open, crate('last', 'MIT', 'last text')]) {
    const joined = parseLicenses(`${list}\n\n---\n\n${crate('next', 'MIT', 'next text')}`)
    assert.deepEqual(
      joined.map((l) => [l.name, l.text]),
      [
        ['last', 'last text'],
        ['next', 'next text']
      ]
    )
  }
})

test('an empty list is an error, not an empty file', () => {
  assert.throws(() => addNotices('', () => null), /listed no crates/)
})

test('both crate templates use the format the settings page reads', () => {
  for (const name of ['backend', 'backend-server']) {
    const template = read(`../../packages/${name}/about.hbs`)
    assert.match(template, /License Copyright:\r?\n===\r?\n\r?\n\{\{\{\.\.\/text\}\}\}/)
  }
})

test('release builds fail without the Rust license list', () => {
  assert.match(read('../../packaging/arch/PKGBUILD'), /REQUIRE_RUST_LICENSES=1 .*yarn build/)
  assert.match(read('../../.github/workflows/release.yml'), /REQUIRE_RUST_LICENSES: '1'/)
  assert.match(read('../plugins/rust-license.ts'), /REQUIRE_RUST_LICENSES === '1'/)
})
