import { createHash } from 'node:crypto'
import { pickLang } from '../shared/lang.mjs'
import type {
  SurfCollectionsSnapshot,
  SurfCollection,
  SurfCollectionItem
} from './surfCollectionsPolicy'
import type { normalizeSurfState } from './surfStatePolicy'

type WireCollections = ReturnType<typeof normalizeSurfState>['collections']
const identity = (prefix: string, value: unknown, n: number) =>
  `${prefix}_${createHash('sha256')
    .update(JSON.stringify([value, n]))
    .digest('hex')
    .slice(0, 32)}`
const sameFolder = (a: SurfCollection, b: SurfCollection) =>
  a.name === b.name &&
  a.parentId === b.parentId &&
  a.color === b.color &&
  a.createdAt === b.createdAt
const sameLink = (a: SurfCollectionItem, b: SurfCollectionItem) =>
  a.collectionId === b.collectionId &&
  a.url === b.url &&
  a.title === b.title &&
  a.addedAt === b.addedAt

// Remote input must already have passed the shared full-state wire validator.
// Existing local objects are never mutated, even when a remote ID collides.
export function mergeCloudCollections(
  local: SurfCollectionsSnapshot,
  remote: WireCollections
): {
  snapshot: SurfCollectionsSnapshot
  folderCount: number
  linkCount: number
  conflicts: number
} {
  const collections = [...local.collections],
    items = [...local.items]
  const folders = new Map(collections.map((f) => [f.id, f]))
  const links = new Map(items.map((l) => [l.id, l]))
  const remoteFolders = new Map(remote.collections.map((f) => [f.id, f]))
  const mapped = new Map<string, string>(),
    visiting = new Set<string>()
  let folderCount = 0,
    linkCount = 0,
    conflicts = 0
  const mapFolder = (id: string): string => {
    const known = mapped.get(id)
    if (known) return known
    const f = remoteFolders.get(id)
    if (!f || visiting.has(id) || visiting.size >= 33 || !f.name.trim())
      throw Error('Invalid folder hierarchy or name')
    visiting.add(id)
    const candidate: SurfCollection = {
      ...f,
      color: f.color as SurfCollection['color'],
      parentId: f.parentId === null ? null : mapFolder(f.parentId)
    }
    visiting.delete(id)
    let target = id,
      found = folders.get(target)
    if (found && !sameFolder(found, candidate)) {
      conflicts++
      for (let n = 0; ; n++) {
        target = identity('col_restore', candidate, n)
        found = folders.get(target)
        if (!found || sameFolder(found, candidate)) break
      }
    }
    if (!found) {
      const added = { ...candidate, id: target }
      folders.set(target, added)
      collections.push(added)
      folderCount++
    }
    mapped.set(id, target)
    return target
  }
  for (const f of remote.collections) mapFolder(f.id)
  for (const l of remote.items) {
    const collectionId = l.collectionId === null ? null : mapped.get(l.collectionId)
    if (collectionId === undefined) throw Error('Unknown collection')
    const candidate: SurfCollectionItem = { ...l, collectionId }
    let target = l.id,
      found = links.get(target)
    if (found && !sameLink(found, candidate)) {
      conflicts++
      for (let n = 0; ; n++) {
        target = identity('lnk_restore', candidate, n)
        found = links.get(target)
        if (!found || sameLink(found, candidate)) break
      }
    }
    if (!found) {
      const added = { ...candidate, id: target }
      links.set(target, added)
      items.push(added)
      linkCount++
    }
  }
  if (collections.length > 500 || items.length > 5000)
    throw Error(
      pickLang(
        'Birleştirme koleksiyon kapasitesini aşıyor; hiçbir değişiklik yapılmadı.',
        'Merge exceeds collection capacity; no changes were made.'
      )
    )
  const snapshot: SurfCollectionsSnapshot = {
    ...local,
    collections,
    items,
    selectedCollectionId:
      local.selectedCollectionId ??
      (remote.selectedCollectionId ? (mapped.get(remote.selectedCollectionId) ?? null) : null)
  }
  return { snapshot, folderCount, linkCount, conflicts }
}
