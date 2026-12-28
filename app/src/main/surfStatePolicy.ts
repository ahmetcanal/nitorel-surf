// Shared wire schema; deliberately never serialize native WebContentsView data or storage wholesale.
export const MAX_SURF_STATE_BYTES = 2 * 1024 * 1024
const record = (x: unknown): Record<string, unknown> => {
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw Error('Invalid object')
  return x as Record<string, unknown>
}
const list = (x: unknown, max: number): unknown[] => {
  if (!Array.isArray(x) || x.length > max) throw Error('Invalid list')
  return x
}
const str = (x: unknown, max = 200): string => {
  if (
    typeof x !== 'string' ||
    x.length > max ||
    [...x].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127)
  )
    throw Error('Invalid text')
  return x
}
const id = (x: unknown): string => {
  const s = str(x, 128)
  if (!/^[a-zA-Z0-9_-]+$/.test(s) || ['__proto__', 'constructor', 'prototype'].includes(s))
    throw Error('Invalid id')
  return s
}
const bool = (x: unknown) => x === true
const choice = (x: unknown, choices: readonly string[]) => {
  const s = str(x, 32)
  if (!choices.includes(s)) throw Error('Invalid choice')
  return s
}
function url(x: unknown) {
  const u = new URL(str(x, 4096))
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password)
    throw Error('Invalid web URL')
  u.search = ''
  u.hash = ''
  return u.href
}
function unique<T extends { id: string }>(rows: T[]) {
  if (new Set(rows.map((x) => x.id)).size !== rows.length) throw Error('Duplicate id')
  return rows
}
function refs(x: unknown, allowed: Set<string>, max = 5000) {
  return [...new Set(list(x, max).map(id))].filter((v) => allowed.has(v))
}
export type SurfSidebarState = {
  version: 1
  format: 'nitorel-surf-sidebar'
  workspaces: { id: string; name: string; color: string }[]
  activeWorkspaceId: string
  tabs: {
    id: string
    workspaceId: string
    url: string
    title: string
    customTitle: string
    pinned: boolean
  }[]
  collections: {
    version: 1
    collections: {
      id: string
      name: string
      parentId: string | null
      color: string
      createdAt: string
    }[]
    items: {
      id: string
      collectionId: string | null
      url: string
      title: string
      addedAt: string
    }[]
    selectedCollectionId: string | null
  }
  groups: { id: string; workspaceId: string; name: string; collapsed: boolean; tabIds: string[] }[]
  archive: { minutes: number; ids: string[] }
  routing: { enabled: boolean; rules: { host: string; workspaceId: string }[] }
  sidebar: {
    width: number
    pinnedGridColumns: number
    expandedCollectionIds: string[]
    collectionsSectionCollapsed: boolean
    localNotebooksCollapsed: boolean
  }
  githubRepos: string[]
  /** Optional mobile-to-desktop shared tabs (omitted when absent to preserve strict wire parity). */
  mobileTabs?: { id: string; url: string; title: string; sentAt: string }[]
}

export function normalizeSurfState(raw: unknown): SurfSidebarState {
  const x = record(raw)
  if (x.version !== 1 || x.format !== 'nitorel-surf-sidebar') throw Error('Unsupported schema')
  const ws = unique(
    list(x.workspaces, 9).map((v) => {
      const w = record(v)
      return {
        id: id(w.id),
        name: str(w.name, 32),
        color: choice(w.color, ['amber', 'ocean', 'sage', 'rose', 'plum'])
      }
    })
  )
  if (!ws.length) throw Error('Missing workspace')
  const wids = new Set(ws.map((w) => w.id))
  const activeWorkspaceId = id(x.activeWorkspaceId)
  if (!wids.has(activeWorkspaceId)) throw Error('Invalid workspace')
  const tabs = unique(
    list(x.tabs, 500).map((v) => {
      const t = record(v)
      const workspaceId = id(t.workspaceId)
      if (!wids.has(workspaceId)) throw Error('Unknown workspace')
      return {
        id: id(t.id),
        workspaceId,
        url: url(t.url),
        title: str(t.title),
        customTitle: str(t.customTitle, 80),
        pinned: bool(t.pinned)
      }
    })
  )
  const tids = new Set(tabs.map((t) => t.id))
  const cs = record(x.collections)
  const folders = unique(
    list(cs.collections, 500).map((v) => {
      const f = record(v)
      return {
        id: id(f.id),
        name: str(f.name, 80),
        parentId: f.parentId === null ? null : id(f.parentId),
        color: choice(f.color, ['amber', 'teal', 'violet', 'rose', 'ink']),
        createdAt: str(f.createdAt, 64)
      }
    })
  )
  const fids = new Set(folders.map((f) => f.id)),
    byId = new Map(folders.map((f) => [f.id, f]))
  for (const f of folders) {
    const seen = new Set([f.id])
    let p = f.parentId
    while (p) {
      if (seen.has(p) || !byId.has(p) || seen.size > 32) throw Error('Invalid folder hierarchy')
      seen.add(p)
      p = byId.get(p)!.parentId
    }
  }
  const items = unique(
    list(cs.items, 5000).map((v) => {
      const l = record(v)
      const collectionId = l.collectionId === null ? null : id(l.collectionId)
      if (collectionId !== null && !fids.has(collectionId)) throw Error('Unknown folder')
      return {
        id: id(l.id),
        collectionId,
        url: url(l.url),
        title: str(l.title),
        addedAt: str(l.addedAt, 64)
      }
    })
  )
  const groups = unique(
    list(x.groups, 500).map((v) => {
      const g = record(v)
      const workspaceId = id(g.workspaceId)
      if (!wids.has(workspaceId)) throw Error('Unknown group workspace')
      return {
        id: id(g.id),
        workspaceId,
        name: str(g.name, 48),
        collapsed: bool(g.collapsed),
        tabIds: refs(g.tabIds, tids).filter((i) =>
          tabs.some((t) => t.id === i && t.workspaceId === workspaceId && !t.pinned)
        )
      }
    })
  )
  const members = new Set<string>()
  for (const g of groups) {
    for (const t of g.tabIds) {
      if (members.has(t)) throw Error('Duplicate group member')
      members.add(t)
    }
  }
  const a = record(x.archive),
    routing = record(x.routing),
    ui = record(x.sidebar)
  const minutes = Number(a.minutes)
  if (![0, 1, 15, 30, 60, 1440, 10080].includes(minutes)) throw Error('Invalid archive interval')
  const rules = list(routing.rules, 100).map((v) => {
    const r = record(v)
    const host = str(r.host, 253),
      workspaceId = id(r.workspaceId)
    if (!wids.has(workspaceId) || !/^([a-z0-9-]+\.)*[a-z0-9-]+$/i.test(host))
      throw Error('Invalid route')
    return { host, workspaceId }
  })
  const width = Number(ui.width),
    columns = Number(ui.pinnedGridColumns)
  if (!Number.isFinite(width) || width < 120 || width > 1000 || ![4, 5, 6].includes(columns))
    throw Error('Invalid sidebar dimensions')
  const githubRepos = list(x.githubRepos, 100).map((v) => {
    const r = str(v, 200)
    if (!/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/i.test(r)) throw Error('Invalid repository')
    return r
  })
  const mobileTabs = Array.isArray(x.mobileTabs)
    ? unique(
        list(x.mobileTabs, 30).map((v) => {
          const m = record(v)
          return {
            id: id(m.id),
            url: url(m.url),
            title: str(m.title, 200),
            sentAt: str(m.sentAt, 64)
          }
        })
      )
    : undefined
  return {
    version: 1 as const,
    format: 'nitorel-surf-sidebar' as const,
    workspaces: ws,
    activeWorkspaceId,
    tabs,
    collections: {
      version: 1 as const,
      collections: folders,
      items,
      selectedCollectionId:
        typeof cs.selectedCollectionId === 'string' && fids.has(cs.selectedCollectionId)
          ? cs.selectedCollectionId
          : null
    },
    groups,
    archive: {
      minutes,
      ids: refs(a.ids, tids).filter((i) => !tabs.some((t) => t.id === i && t.pinned))
    },
    routing: { enabled: bool(routing.enabled), rules },
    sidebar: {
      width,
      pinnedGridColumns: columns,
      expandedCollectionIds: refs(ui.expandedCollectionIds, fids),
      collectionsSectionCollapsed: bool(ui.collectionsSectionCollapsed),
      localNotebooksCollapsed: bool(ui.localNotebooksCollapsed)
    },
    githubRepos,
    ...(mobileTabs && mobileTabs.length > 0 ? { mobileTabs } : {})
  }
}
