import assert from 'node:assert/strict'
import { test } from 'node:test'

const { isSurfVaultPath } = await import('../src/main/nitorelVaultPath.ts')
const { safeName, conflictPath, parseVaultPath } = await import(
  '../src/renderer/Core/nitorel/vaultPaths.ts'
)
const { buildSourceMarkdown, isSourceMarkdown, sourceUrlOf, transcriptMarkdown, dayOf } =
  await import('../src/renderer/Core/nitorel/sourceMarkdown.ts')

test('sync proxy only reaches Markdown files in the Surf folder', () => {
  for (const ok of ['Surf/Taslaklar/Not.md', 'Surf/Ai/Alt/Başlık (2).md']) {
    assert.equal(isSurfVaultPath(ok), true, ok)
  }
  for (const bad of [
    'Notlar/gizli.md',
    'Surf/../Notlar/gizli.md',
    'Surf/./a.md',
    'Surf//a.md',
    'Surf/a.txt',
    'surf/a.md',
    'Surf/a\\b.md',
    'Surf/a\nb.md',
    `Surf/${'x'.repeat(600)}.md`,
    42,
    null
  ]) {
    assert.equal(isSurfVaultPath(bad), false, String(bad))
  }
})

test('note and notebook names become safe file names', () => {
  assert.equal(safeName('Plan: 2026/Q1?', 'x'), 'Plan- 2026-Q1-')
  assert.equal(safeName('  ..gizli  ', 'x'), 'gizli')
  assert.equal(safeName('', 'Adsız not'), 'Adsız not')
  assert.equal(safeName('...', 'Adsız not'), 'Adsız not')
  assert.equal(safeName('a'.repeat(300), 'x').length, 120)
  assert.equal(safeName('Sosyal   Medya', 'x'), 'Sosyal Medya')
})

test('conflict copies keep the folder and get a readable stamp', () => {
  const at = new Date(2026, 11, 12, 9, 5)
  assert.equal(conflictPath('Surf/Ai/Not.md', at), 'Surf/Ai/Not (çakışma Surf 2026-12-12 09-05).md')
})

test('vault paths map back to notebook and title', () => {
  assert.deepEqual(parseVaultPath('Surf/Ai/Not.md'), { notebook: 'Ai', title: 'Not' })
  assert.deepEqual(parseVaultPath('Surf/Taslaklar/Fikir.md'), { notebook: null, title: 'Fikir' })
  assert.deepEqual(parseVaultPath('Surf/Ai/Alt/Not.md'), { notebook: 'Ai', title: 'Alt - Not' })
  assert.equal(parseVaultPath('Surf/Not.md'), null)
  assert.equal(parseVaultPath('Notlar/Ai/Not.md'), null)
})

const page = {
  kind: 'sayfa',
  title: 'Derin  Çalışma',
  url: 'https://ornek.com/derin?a=1',
  author: 'Cal',
  published: '2024-03-05T10:00:00Z',
  site: 'Örnek',
  image: '',
  description: 'Odak "üzerine"\nnotlar',
  notebook: 'Okuma',
  saved: '2026-12-13',
  body: 'Metin **burada**.'
}

test('sources become Markdown with a marker the notes sync recognises', () => {
  const md = buildSourceMarkdown(page)
  assert.match(md, /^---\ntype: kaynak\nsurf: sayfa\ntitle: "Derin Çalışma"\n/)
  assert.match(md, /\nsource: "https:\/\/ornek.com\/derin\?a=1"\n/)
  assert.match(md, /\npublished: "2024-03-05"\n/)
  assert.match(md, /\ndescription: "Odak \\"üzerine\\" notlar"\n/)
  assert.match(md, /\n# Derin Çalışma\n/)
  assert.match(md, /"Okuma" defterinden sayfa/)
  assert.ok(md.trimEnd().endsWith('Metin **burada**.'))
  assert.equal(isSourceMarkdown(md), true)
  assert.equal(sourceUrlOf(md), 'https://ornek.com/derin?a=1')
  assert.equal(isSourceMarkdown(buildSourceMarkdown({ ...page, kind: 'video' })), true)
  const pdfDoc = buildSourceMarkdown({
    ...page,
    kind: 'belge',
    title: 'Araştırma Raporu',
    url: 'https://ornek.com/rapor.pdf',
    body: '> Bu belge ikili dosya olarak Surf içinde yerelde saklanır.'
  })
  assert.match(pdfDoc, /^---\ntype: kaynak\nsurf: belge\ntitle: "Araştırma Raporu"\n/)
  assert.match(pdfDoc, /"Okuma" defterinden belge/)
  assert.equal(isSourceMarkdown(pdfDoc), true)
  assert.equal(sourceUrlOf(pdfDoc), 'https://ornek.com/rapor.pdf')
})

test('notes are never mistaken for sources', () => {
  assert.equal(isSourceMarkdown('# Not\n\nsurf: sayfa\n'), false)
  assert.equal(isSourceMarkdown('---\ntitle: x\n---\nmetin'), false)
  assert.equal(isSourceMarkdown('---\nsurf: not\n---\n'), false)
  assert.equal(sourceUrlOf('# Not'), null)
})

test('transcripts get linked timestamps, one paragraph a minute', () => {
  const md = transcriptMarkdown('https://www.youtube.com/watch?v=abc', [
    { text: 'merhaba', start: 0 },
    { text: 'dünya', start: 30 },
    { text: 'ikinci', start: 61 },
    { text: 'saat', start: 3725 }
  ])
  assert.equal(
    md,
    '## Transkript\n\n' +
      '**[00:00](https://www.youtube.com/watch?v=abc&t=0s)** merhaba dünya\n\n' +
      '**[01:01](https://www.youtube.com/watch?v=abc&t=61s)** ikinci\n\n' +
      '**[1:02:05](https://www.youtube.com/watch?v=abc&t=3725s)** saat'
  )
  assert.equal(transcriptMarkdown('x', []), '')
})

test('dates reduce to a day or nothing', () => {
  assert.equal(dayOf('2024-03-05T10:00:00Z'), '2024-03-05')
  assert.equal(dayOf('dün'), '')
  assert.equal(dayOf(null), '')
})
