import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, mkdir, writeFile, symlink, rm, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isPathSafe, resolveContainedFile } from '../src/main/pathPolicy.ts'

test('component-aware paths reject sibling prefixes and traversal', () => {
  const base = join(tmpdir(), 'resources')
  assert.equal(isPathSafe(base, join(base, 'note.md')), true)
  assert.equal(isPathSafe(base, 'nested/note.md'), true)
  assert.equal(isPathSafe(base, '../resources-private/key'), false)
  assert.equal(isPathSafe(base, base + '-private/key'), false)
  assert.equal(isPathSafe(base, '../../outside'), false)
})

test('existing file containment rejects symlink escape, directory and missing paths', async () => {
  const root = await mkdtemp(join(tmpdir(), 'surf-path-test-'))
  try {
    const base = join(root, 'resources')
    const other = join(root, 'resources-private')
    await mkdir(base); await mkdir(other)
    await writeFile(join(base, 'note.md'), 'ok')
    await writeFile(join(other, 'private.md'), 'private')
    await symlink(join(other, 'private.md'), join(base, 'escape'))
    await symlink(join(base, 'note.md'), join(base, 'inside'))
    assert.equal(await resolveContainedFile(base, join(base, 'note.md')), await realpath(join(base, 'note.md')))
    assert.equal(await resolveContainedFile(base, join(base, 'inside')), await realpath(join(base, 'note.md')))
    for (const target of [join(base, 'escape'), other, base, join(base, 'missing'), join(other, 'private.md')]) {
      assert.equal(await resolveContainedFile(base, target), null)
    }
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('resolveContainedFile surfaces non-ENOENT filesystem errors instead of returning null', async () => {
  const root = await mkdtemp(join(tmpdir(), 'surf-path-loop-'))
  try {
    const base = join(root, 'resources')
    await mkdir(base)
    await symlink(join(base, 'loop-b'), join(base, 'loop-a'))
    await symlink(join(base, 'loop-a'), join(base, 'loop-b'))
    await assert.rejects(
      () => resolveContainedFile(base, join(base, 'loop-a')),
      (err) => err?.code === 'ELOOP'
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
