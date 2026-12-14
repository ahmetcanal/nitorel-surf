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
