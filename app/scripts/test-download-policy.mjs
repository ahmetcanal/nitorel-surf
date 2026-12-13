import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyFile, mkdtemp, mkdir, readFile, rm, stat, symlink, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createDownloadCompletionController,
  isSafeDownloadName,
  isResourceDownloadDestination,
  moveFileAcrossDevices
} from '../src/main/downloadPolicy.ts'

test('download names cannot act as paths', () => {
  for (const name of ['report.pdf', 'türkçe dosya.txt']) assert.equal(isSafeDownloadName(name), true)
  for (const name of ['', '.', '..', '../file', 'nested/file', 'nested\\file', 'C:file', 'file\u0000', 'file.']) assert.equal(isSafeDownloadName(name), false)
})

test('renderer destinations must stay inside the real resource directory', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'surf-download-policy-'))
  try {
    const root = join(dir, 'resources')
    const outside = join(dir, 'resources-other')
    await mkdir(root)
    await mkdir(outside)
    await writeFile(join(root, 'existing'), 'test')
    await symlink(outside, join(root, 'escape'))
    await symlink(join(outside, 'file'), join(root, 'link'))
    assert.equal(await isResourceDownloadDestination(root, join(root, 'new')), true)
    assert.equal(await isResourceDownloadDestination(root, join(root, 'existing')), true)
    for (const target of [root, 'relative', join(outside, 'file'), join(root, 'escape', 'file'), join(root, 'link')]) {
      assert.equal(await isResourceDownloadDestination(root, target), false)
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('moveFileAcrossDevices renames directly when on the same filesystem', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'surf-download-move-'))
  try {
    const src = join(dir, 'temp.bin')
    const dest = join(dir, 'final.bin')
    await writeFile(src, 'payload-same-fs')
    await moveFileAcrossDevices(src, dest)
    assert.equal(await readFile(dest, 'utf8'), 'payload-same-fs')
    await assert.rejects(() => stat(src), { code: 'ENOENT' })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('moveFileAcrossDevices falls back to copy+unlink on EXDEV', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'surf-download-exdev-'))
  try {
    const src = join(dir, 'temp.png')
    const dest = join(dir, 'resource.png')
    await writeFile(src, 'payload-cross-fs')
    let renameCalls = 0
    await moveFileAcrossDevices(src, dest, {
      rename: async () => {
        renameCalls++
        const err = new Error('EXDEV: cross-device link not permitted')
        err.code = 'EXDEV'
        throw err
      },
      copyFile,
      unlink
    })
    assert.equal(renameCalls, 1)
    assert.equal(await readFile(dest, 'utf8'), 'payload-cross-fs')
    await assert.rejects(() => stat(src), { code: 'ENOENT' })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('moveFileAcrossDevices rethrows non-EXDEV errors without copying or deleting', async () => {
  let copied = false
  let unlinked = false
  await assert.rejects(
    () =>
      moveFileAcrossDevices('/tmp/a', '/dest/b', {
        rename: async () => {
          const err = new Error('permission denied')
          err.code = 'EACCES'
          throw err
        },
        copyFile: async () => {
          copied = true
        },
        unlink: async () => {
          unlinked = true
        }
      }),
    { code: 'EACCES' }
  )
  assert.equal(copied, false)
  assert.equal(unlinked, false)
})

test('download completion controller promotes fast downloads that finish before destination resolves', async () => {
  const events = []
  const controller = createDownloadCompletionController({
    resume: () => events.push('resume'),
    cancel: () => events.push('cancel'),
    cleanupListener: () => events.push('cleanup'),
    finalize: async (state) => {
      events.push(`finalize:${state}`)
    }
  })

  await controller.onDownloadDone('completed')
  assert.deepEqual(events, [])

  await controller.onDestinationResolved()
  assert.deepEqual(events, ['cleanup', 'finalize:completed'])
})

test('download completion controller cancels and cleans up when destination is rejected after fast completion', async () => {
  const events = []
  const controller = createDownloadCompletionController({
    resume: () => events.push('resume'),
    cancel: () => events.push('cancel'),
    cleanupListener: () => events.push('cleanup'),
    finalize: async (state) => {
      events.push(`finalize:${state}`)
    }
  })

  await controller.onDownloadDone('completed')
  assert.deepEqual(events, [])

  await controller.onDestinationRejected()
  assert.deepEqual(events, ['cleanup', 'finalize:cancelled'])
})

test('download completion controller resumes slow downloads and finalizes once done', async () => {
  const events = []
  const controller = createDownloadCompletionController({
    resume: () => events.push('resume'),
    cancel: () => events.push('cancel'),
    cleanupListener: () => events.push('cleanup'),
    finalize: async (state) => {
      events.push(`finalize:${state}`)
    }
  })

  await controller.onDestinationResolved()
  assert.deepEqual(events, ['resume'])

  await controller.onDownloadDone('completed')
  assert.deepEqual(events, ['resume', 'cleanup', 'finalize:completed'])
})

test('download completion controller cancels in-progress downloads when save dialog is dismissed', async () => {
  const events = []
  const controller = createDownloadCompletionController({
    resume: () => events.push('resume'),
    cancel: () => events.push('cancel'),
    cleanupListener: () => events.push('cleanup'),
    finalize: async (state) => {
      events.push(`finalize:${state}`)
    }
  })

  await controller.onDestinationRejected()
  assert.deepEqual(events, ['cancel'])

  await controller.onDownloadDone('cancelled')
  assert.deepEqual(events, ['cancel', 'cleanup', 'finalize:cancelled'])
})

test('download completion controller reports early failures once and ignores late destination replies', async () => {
  const events = []
  const controller = createDownloadCompletionController({
    resume: () => events.push('resume'),
    cancel: () => events.push('cancel'),
    cleanupListener: () => events.push('cleanup'),
    finalize: async (state) => {
      events.push(`finalize:${state}`)
    }
  })

  await controller.onDownloadDone('interrupted')
  await controller.onDestinationResolved()
  await controller.onDestinationRejected()
  assert.deepEqual(events, ['cleanup', 'finalize:interrupted'])
})

test('downloadManager does not pause PDF viewer downloads and uses cross-device move', async () => {
  const src = await readFile(new URL('../src/main/downloadManager.ts', import.meta.url), 'utf8')
  const pdfIdx = src.indexOf('if (sourceIsPDFViewer)')
  const pauseIdx = src.indexOf('downloadItem.pause()')
  assert.ok(pdfIdx > 0 && pauseIdx > pdfIdx, 'downloadItem.pause() must occur only after the sourceIsPDFViewer branch')
  assert.ok(src.includes('moveFileAcrossDevices(tempDownloadPath, destination)'))
  assert.equal(src.includes('fsp.rename(tempDownloadPath'), false)
})
