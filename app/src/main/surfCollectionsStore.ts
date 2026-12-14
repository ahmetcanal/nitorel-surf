import fs from 'node:fs/promises'
import path from 'node:path'
import { app } from 'electron'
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
    folderCount: current.folders.length,
    linkCount: current.links.length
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

    const name = folderName.trim() || `Açık Sekmeler (${new Date().toLocaleDateString('tr-TR')})`
    const created = applySurfCollectionsMutation(current, {
      type: 'create_folder',
      name
    })
    if (!created.ok) {
      return { folderId: null, linksAdded: 0, snapshot: current }
    }
    current = created.snapshot
    const folderId = created.folder?.id ?? current.folders[current.folders.length - 1]?.id ?? null
    if (!folderId) {
      return { folderId: null, linksAdded: 0, snapshot: current }
    }

    let linksAdded = 0
    for (const tab of validTabs) {
      const added = applySurfCollectionsMutation(current, {
        type: 'add_link',
        folderId,
        url: tab.url,
        title: tab.title || tab.url
      })
      if (added.ok) {
        current = added.snapshot
        linksAdded++
      }
    }

    await writeSnapshotToDisk(current)
    onChanged?.(current)
    return { folderId, linksAdded, snapshot: current }
  })
  writeQueue = task.catch(() => {})
  return task
}
