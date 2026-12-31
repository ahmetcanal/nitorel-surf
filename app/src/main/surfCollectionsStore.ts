import fs from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { parsePortableBackup, recoveryTree } from './portableBackupPolicy'
import { mergeCloudCollections } from './surfCloudRestorePolicy'
import { normalizeSurfState } from './surfStatePolicy'
import path from 'node:path'
import { app } from 'electron'
import { pickLang } from '@deta/utils/i18n'
import {
  applySurfCollectionsMutation,
  defaultSurfCollectionsSnapshot,
  normalizeCollectionUrl,
  sanitizeSurfCollectionsSnapshot,
  type SurfCollectionsMutation,
  type SurfCollectionsMutationResult,
  type SurfCollectionsSnapshot
} from './surfCollectionsPolicy'
import {
  applyBookmarkImport,
  parseBookmarksHtml,
  type BookmarkImportSummary
} from './bookmarkHtmlImport'
import { exportBookmarksHtml } from './bookmarkHtmlExport'

const STORAGE_FILENAME = 'surf-collections.json'

let cachedSnapshot: SurfCollectionsSnapshot | null = null
let writeQueue: Promise<unknown> = Promise.resolve()

function getStoragePath(): string {
  return path.join(app.getPath('userData'), STORAGE_FILENAME)
}

async function readSnapshotFromDisk(): Promise<SurfCollectionsSnapshot> {
  if (cachedSnapshot) return cachedSnapshot
  const filePath = getStoragePath()
  let raw: string
  try {
    raw = await fs.readFile(filePath, 'utf-8')
  } catch (error) {
    // First run: no file yet is the only case that legitimately starts empty.
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    cachedSnapshot = defaultSurfCollectionsSnapshot()
    return cachedSnapshot
  }
  // A corrupt file must not silently become an empty snapshot: the next write
  // would overwrite the user's collections with nothing.
  cachedSnapshot = sanitizeSurfCollectionsSnapshot(JSON.parse(raw))
  return cachedSnapshot
}

async function writeSnapshotToDisk(snapshot: SurfCollectionsSnapshot): Promise<void> {
  const filePath = getStoragePath()
  const dir = path.dirname(filePath)
  await fs.mkdir(dir, { recursive: true })
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`
  await fs.writeFile(tmpPath, JSON.stringify(snapshot, null, 2), 'utf-8')
  await fs.rename(tmpPath, filePath)
  cachedSnapshot = snapshot
}

export async function getSurfCollections(): Promise<SurfCollectionsSnapshot> {
  return readSnapshotFromDisk()
}

export function mutateSurfCollections(
  mutation: SurfCollectionsMutation,
  onChanged?: (snapshot: SurfCollectionsSnapshot) => void
): Promise<SurfCollectionsMutationResult> {
  const task = writeQueue.then(async () => {
    const current = await readSnapshotFromDisk()
    const result = applySurfCollectionsMutation(current, mutation)
    if (!result.ok) return result
    await writeSnapshotToDisk(result.snapshot)
    onChanged?.(result.snapshot)
    return result
  })
  writeQueue = task.catch(() => {})
  return task
}

export function importBookmarksHtmlToStore(
  html: string,
  onChanged?: (snapshot: SurfCollectionsSnapshot) => void
): Promise<BookmarkImportSummary> {
  const task = writeQueue.then(async () => {
    const current = await readSnapshotFromDisk()
    const parsed = parseBookmarksHtml(html, normalizeCollectionUrl)
    const summary = applyBookmarkImport(current, parsed, applySurfCollectionsMutation)
    if (summary.foldersCreated > 0 || summary.linksAdded > 0) {
      await writeSnapshotToDisk(summary.snapshot)
      onChanged?.(summary.snapshot)
    }
    return summary
  })
  writeQueue = task.catch(() => {})
  return task
}

export async function exportBookmarksHtmlFromStore(): Promise<{
  html: string
  folderCount: number
  linkCount: number
}> {
  const current = await readSnapshotFromDisk()
  return {
    html: exportBookmarksHtml(current),
    folderCount: current.collections.length,
    linkCount: current.items.length
  }
}

export function saveTabsToNewCollection(
  folderName: string,
  tabs: { url: string; title: string }[],
  onChanged?: (snapshot: SurfCollectionsSnapshot) => void
): Promise<{ folderId: string | null; linksAdded: number; snapshot: SurfCollectionsSnapshot }> {
  const task = writeQueue.then(async () => {
    let current = await readSnapshotFromDisk()
    const validTabs = tabs
      .map((t) => ({ url: normalizeCollectionUrl(t.url), title: (t.title || '').trim() }))
      .filter((t): t is { url: string; title: string } => Boolean(t.url))

    if (validTabs.length === 0) {
      return { folderId: null, linksAdded: 0, snapshot: current }
    }

    const dateLocale = pickLang('tr-TR', 'en-US')
    const name =
      folderName.trim() ||
      pickLang(
        `Açık Sekmeler (${new Date().toLocaleDateString(dateLocale)})`,
        `Open Tabs (${new Date().toLocaleDateString(dateLocale)})`
      )
    const created = applySurfCollectionsMutation(current, {
      type: 'create-collection',
      name
    })
    if (!created.ok) {
      return { folderId: null, linksAdded: 0, snapshot: current }
    }
    current = created.snapshot
    const folderId = created.collectionId ?? null
    if (!folderId) {
      return { folderId: null, linksAdded: 0, snapshot: current }
    }

    const added = applySurfCollectionsMutation(current, {
      type: 'add-links',
      collectionId: folderId,
      links: validTabs
    })
    if (!added.ok || !added.addedCount) {
      return { folderId: null, linksAdded: 0, snapshot: await readSnapshotFromDisk() }
    }
    current = added.snapshot
    const linksAdded = added.addedCount

    await writeSnapshotToDisk(current)
    onChanged?.(current)
    return { folderId, linksAdded, snapshot: current }
  })
  writeQueue = task.catch(() => {})
  return task
}

// Single serialized atomic write, never replace or remove existing records.
export function restorePortableBackup(
  input: unknown,
  onChanged?: (snapshot: SurfCollectionsSnapshot) => void
): Promise<{ folders: number; links: number }> {
  const backup = parsePortableBackup(input)
  const task = writeQueue.then(async () => {
    const current = await readSnapshotFromDisk()
    const recovered = recoveryTree(backup, () => randomUUID())
    const now = new Date().toISOString()
    const next: SurfCollectionsSnapshot = {
      ...current,
      collections: [
        ...current.collections,
        ...recovered.folders.map((f) => ({ ...f, color: 'amber' as const, createdAt: now }))
      ],
      items: [
        ...current.items,
        ...recovered.links.map((l) => ({
          id: randomUUID(),
          collectionId: l.folderId,
          url: l.url,
          title: l.title,
          addedAt: now
        }))
      ],
      selectedCollectionId: current.selectedCollectionId
    }
    await writeSnapshotToDisk(next)
    onChanged?.(next)
    return { folders: recovered.folders.length, links: recovered.links.length }
  })
  writeQueue = task.catch(() => {})
  return task
}

// Serialize with all existing collection mutations; check account again inside the queue.
export function restoreCloudCollections(
  raw: unknown,
  authorized: () => Promise<boolean>,
  onChanged?: (snapshot: SurfCollectionsSnapshot) => void
): Promise<{ folderCount: number; linkCount: number; conflicts: number }> {
  const remote = normalizeSurfState(raw)
  const task = writeQueue.then(async () => {
    const local = await readSnapshotFromDisk()
    const result = mergeCloudCollections(local, remote.collections)
    if (!(await authorized())) {
      throw Error(
        pickLang('Hesap veya geri yükleme işlemi değişti.', 'Account or restore operation changed.')
      )
    }
    if (
      result.folderCount ||
      result.linkCount ||
      result.snapshot.selectedCollectionId !== local.selectedCollectionId
    ) {
      await writeSnapshotToDisk(result.snapshot)
      onChanged?.(result.snapshot)
    }
    return {
      folderCount: result.folderCount,
      linkCount: result.linkCount,
      conflicts: result.conflicts
    }
  })
  writeQueue = task.catch(() => {})
  return task
}
