import assert from 'node:assert/strict'
import { test } from 'node:test'

const { isMarksVaultPath } = await import('../src/main/nitorelVaultPath.ts')
const { buildClipMarkdown, clipFileName, isoDay, marksNote, numberedName, parseTags } =
  await import('../src/main/nitorelClipFormat.ts')

const clip = {
  url: 'https://ornek.com/yazi',
  title: 'Odak: "derin" çalışma',
  author: 'Ayşe',
  published: '2026-03-05T10:00:00Z',
  description: 'Kısa özet',
  site: 'Örnek',
  image: '',
  wordCount: 3,
  content: 'Bu bir **paragraf**.'
}

test('clips only go directly into the vault Marks folder', () => {
  for (const ok of ['Marks/Yazı.md', 'Marks/Başlık (2).md'])
    assert.equal(isMarksVaultPath(ok), true, ok)
  for (const bad of [
    'Surf/a.md',
    'Marks/../Notlar/a.md',
    'Marks/alt/a.md',
    'Marks/a.txt',
    'marks/a.md',
    'Marks/a\nb.md',
    'Marks/',
    null
  ]) {
    assert.equal(isMarksVaultPath(bad), false, String(bad))
  }
})

test('markdown has frontmatter, title and content', () => {
  const md = buildClipMarkdown(clip, {
    frontmatter: true,
    tags: 'clippings, #okunacak, clippings',
    created: '2026-12-12'
  })
  assert.equal(
    md,
    [
      '---',
      'title: "Odak: \\"derin\\" çalışma"',
      'source: "https://ornek.com/yazi"',
      'author: "Ayşe"',
      'published: "2026-03-05"',
      'created: "2026-12-12"',
      'description: "Kısa özet"',
      'site: "Örnek"',
      'tags:',
      '  - "clippings"',
      '  - "okunacak"',
      '---',
      '',
      '# Odak: "derin" çalışma',
      '',
      'Bu bir **paragraf**.',
      ''
    ].join('\n')
  )
})

test('without frontmatter or content it still makes a useful file', () => {
  const md = buildClipMarkdown(
    { ...clip, content: '' },
    { frontmatter: false, tags: '', created: '2026-12-12' }
  )
  assert.equal(md, '# Odak: "derin" çalışma\n\n[https://ornek.com/yazi](https://ornek.com/yazi)\n')
})

test('file names are safe and numbered', () => {
  assert.equal(clipFileName('a/b: c? <d> #e'), 'a-b- c- -d- -e')
  assert.equal(clipFileName('  ...  '), 'Web kırpıntısı')
  assert.equal(numberedName('Yazı', 1), 'Yazı.md')
  assert.equal(numberedName('Yazı', 3), 'Yazı (3).md')
})

test('helpers', () => {
  assert.deepEqual(parseTags(' a , #b c ,, a'), ['a', 'b-c'])
  assert.equal(isoDay('March 5, 2026'), '2026-03-05')
  assert.equal(isoDay('dün'), 'dün')
  const note = marksNote(clip, ['kasa/Marks/Yazı.md'])
  assert.match(note, /Kısa özet/)
  assert.match(note, /Markdown: kasa\/Marks\/Yazı.md/)
  assert.ok(marksNote({ ...clip, description: 'x'.repeat(5000) }, []).length <= 2000)
})

const { readFileSync } = await import('node:fs')
const vm = await import('node:vm')
const {
  CLIP_CONTENT_MISSING_TEXT,
  CLIP_EXTRACT_SCRIPT,
  defuddleLoaderScript,
  normalizeClip,
  runClipExtraction
} = await import('../src/main/nitorelClipExtract.ts')

/** Electron resolves a multi-source isolated-world call with the FIRST source's value. */
function electronLikeRunner(evaluate) {
  const calls = []
  const run = async (worldId, scripts, userGesture) => {
    calls.push({ worldId, count: scripts.length, userGesture })
    const values = scripts.map((s) => evaluate(s.code))
    return values[0]
  }
  return { run, calls }
}

const pageClip = { ...clip, wordCount: 3 }
const fakeEvaluate = (code) =>
  code === CLIP_EXTRACT_SCRIPT ? pageClip : code.includes("typeof Defuddle === 'function'")

test('clipper loads Defuddle and extracts in separate calls (one script each)', async () => {
  const { run, calls } = electronLikeRunner(fakeEvaluate)
  const result = await runClipExtraction(run, 1099, 'var Defuddle = function () {}')
  assert.equal(result.content, 'Bu bir **paragraf**.')
  assert.equal(result.author, 'Ayşe')
  assert.equal(calls.length, 2)
  for (const call of calls) {
    assert.equal(call.count, 1, 'a multi-source call returns only the first result in Electron')
    assert.equal(call.worldId, 1099)
  }
})

test('clipper reports a loader failure instead of saving an empty body', async () => {
  const { run } = electronLikeRunner(() => false)
  await assert.rejects(runClipExtraction(run, 1099, ''), /defuddle_not_loaded/)
})

test('clipper rejects an extract result without content', async () => {
  const { run } = electronLikeRunner(() => true)
  await assert.rejects(runClipExtraction(run, 1099, ''), /defuddle_no_result/)
})

test('normalizeClip keeps only known fields with safe types', () => {
  assert.equal(normalizeClip(null), null)
  assert.equal(normalizeClip(true), null)
  assert.equal(normalizeClip({ title: 'x' }), null)
  assert.deepEqual(normalizeClip({ content: 'c', title: 5, wordCount: '7', extra: 'no' }), {
    url: '',
    title: '',
    author: '',
    published: '',
    description: '',
    site: '',
    image: '',
    wordCount: 7,
    content: 'c'
  })
})

test('the bundled Defuddle defines a global when run through the loader script', () => {
  const source = readFileSync(new URL('../src/main/vendor/defuddle.full.js', import.meta.url), 'utf8')
  const sandbox = {}
  sandbox.self = sandbox
  const context = vm.createContext(sandbox)
  assert.equal(vm.runInContext(defuddleLoaderScript(source), context), true)
  // A second load on the same page keeps the existing global and does not re-run the bundle.
  assert.equal(vm.runInContext(defuddleLoaderScript('throw new Error("ran twice")'), context), true)
})

test('the content-missing warning is plain Turkish text', () => {
  assert.match(CLIP_CONTENT_MISSING_TEXT, /içeriği okunamadı/)
})
