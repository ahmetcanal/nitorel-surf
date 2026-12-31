import { pickLang } from '../shared/lang.mjs'

export const MAX_BACKUP_BYTES = 8 * 1024 * 1024
export type BackupFolder = { id: string; name: string; parentId: string | null }
export type BackupLink = { folderId: string | null; url: string; title: string }
export type BackupTab = { workspace: string; url: string; title: string }
export type PortableBackup = {
  version: 1
  format: 'nitorel-surf-links'
  createdAt: string
  folders: BackupFolder[]
  links: BackupLink[]
  tabs: BackupTab[]
}
const MAX_FOLDERS = 500,
  MAX_LINKS = 5000,
  MAX_TABS = 500
const object = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === 'object' && !Array.isArray(x)
function label(x: unknown, limit: number): string {
  return typeof x === 'string'
    ? Array.from(x, (ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? ' ' : ch))
        .join('')
        .trim()
        .slice(0, limit)
    : ''
}
// Deliberately exclude query and fragment: they can contain OAuth codes or signed URLs.
// Titles and paths may still be private. The export dialog explains this.
export function portableUrl(x: unknown): string | null {
  if (typeof x !== 'string' || x.length > 4096) return null
  try {
    const u = new URL(x)
    if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password) return null
    u.search = ''
    u.hash = ''
    return u.href
  } catch {
    return null
  }
}
export function parsePortableBackup(raw: unknown): PortableBackup {
  if (!object(raw) || raw.version !== 1 || raw.format !== 'nitorel-surf-links')
    throw new Error('Unsupported backup format')
  const { folders, links, tabs } = raw
  if (
    !Array.isArray(folders) ||
    folders.length > MAX_FOLDERS ||
    !Array.isArray(links) ||
    links.length > MAX_LINKS ||
    !Array.isArray(tabs) ||
    tabs.length > MAX_TABS
  )
    throw new Error('Invalid backup limits')
  const ids = new Map<string, BackupFolder>()
  for (const f of folders) {
    if (
      !object(f) ||
      typeof f.id !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(f.id) ||
      ids.has(f.id) ||
      !label(f.name, 80) ||
      !(f.parentId === null || typeof f.parentId === 'string')
    )
      throw new Error('Invalid folder')
    ids.set(f.id, { id: f.id, name: label(f.name, 80), parentId: f.parentId })
  }
  for (const f of ids.values()) {
    const seen = new Set([f.id])
    let parent = f.parentId
    while (parent !== null) {
      const next = ids.get(parent)
      if (!next || seen.has(parent) || seen.size >= 32) throw new Error('Invalid folder hierarchy')
      seen.add(parent)
      parent = next.parentId
    }
  }
  const cleanLinks: BackupLink[] = [],
    cleanTabs: BackupTab[] = []
  const linkKeys = new Set<string>(),
    tabKeys = new Set<string>()
  for (const l of links) {
    if (
      !object(l) ||
      !(l.folderId === null || (typeof l.folderId === 'string' && ids.has(l.folderId)))
    )
      throw new Error('Invalid link folder')
    const url = portableUrl(l.url)
    if (!url) throw new Error('Invalid link URL')
    const key = JSON.stringify([l.folderId, url])
    if (linkKeys.has(key)) continue
    linkKeys.add(key)
    cleanLinks.push({ folderId: l.folderId, url, title: label(l.title, 200) || url })
  }
  for (const t of tabs) {
    if (!object(t)) throw new Error('Invalid tab')
    const url = portableUrl(t.url),
      workspace = label(t.workspace, 80) || pickLang('Genel', 'General')
    if (!url) throw new Error('Invalid tab URL')
    const key = JSON.stringify([workspace, url])
    if (tabKeys.has(key)) continue
    tabKeys.add(key)
    cleanTabs.push({ workspace, url, title: label(t.title, 200) || url })
  }
  if (!ids.size && !cleanTabs.length && !cleanLinks.length) throw new Error('Empty backup')
  return {
    version: 1,
    format: 'nitorel-surf-links',
    createdAt: label(raw.createdAt, 64) || new Date().toISOString(),
    folders: [...ids.values()],
    links: cleanLinks,
    tabs: cleanTabs
  }
}
export function makePortableBackup(collections: unknown, tabs: unknown): PortableBackup {
  if (
    !object(collections) ||
    !Array.isArray(collections.collections) ||
    !Array.isArray(collections.items) ||
    !Array.isArray(tabs)
  )
    throw new Error('Invalid source')
  if (
    collections.collections.length > MAX_FOLDERS ||
    collections.items.length > MAX_LINKS ||
    tabs.length > MAX_TABS
  )
    throw new Error('Backup too large')
  const folders = collections.collections.map((f) => ({
    id: f.id,
    name: f.name,
    parentId: f.parentId
  }))
  const links = collections.items
    .filter((l) => object(l) && portableUrl(l.url))
    .map((l) => ({ folderId: l.collectionId, url: portableUrl(l.url), title: l.title }))
  const cleanTabs = tabs
    .filter((t) => object(t) && portableUrl(t.url))
    .map((t) => ({ workspace: t.workspace, url: portableUrl(t.url), title: t.title }))
  return parsePortableBackup({
    version: 1,
    format: 'nitorel-surf-links',
    createdAt: new Date().toISOString(),
    folders,
    links,
    tabs: cleanTabs
  })
}
export function recoveryTree(
  backup: PortableBackup,
  id: () => string
): { rootId: string; folders: BackupFolder[]; links: BackupLink[] } {
  const rootId = id()
  const folders: BackupFolder[] = [
    {
      id: rootId,
      name:
        pickLang('Geri yüklenen yedek · ', 'Restored backup · ') +
        new Date().toISOString().slice(0, 10),
      parentId: null
    }
  ]
  const ids = new Map(backup.folders.map((f) => [f.id, id()]))
  for (const f of backup.folders)
    folders.push({
      id: ids.get(f.id)!,
      name: f.name,
      parentId: f.parentId ? ids.get(f.parentId)! : rootId
    })
  const links = backup.links.map((l) => ({
    ...l,
    folderId: l.folderId === null ? rootId : ids.get(l.folderId)!
  }))
  if (backup.tabs.length) {
    const tabsRoot = id()
    folders.push({ id: tabsRoot, name: pickLang('Açık sekmeler', 'Open tabs'), parentId: rootId })
    const ws = new Map<string, string>()
    for (const tab of backup.tabs) {
      let folderId = ws.get(tab.workspace)
      if (!folderId) {
        folderId = id()
        ws.set(tab.workspace, folderId)
        folders.push({ id: folderId, name: tab.workspace, parentId: tabsRoot })
      }
      links.push({ folderId, url: tab.url, title: tab.title })
    }
  }
  return { rootId, folders, links }
}
