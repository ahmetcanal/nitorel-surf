import { pickLang } from '../../../shared/lang.mjs'
import type { CloudLayout } from './cloudLayoutRestore'
import type { WorkspaceRoutingState } from './workspaceRoutingModel'
import type { ArchiveMinutes } from './tabArchiveModel'
type Policies = {
  normalizeRoutingState: (raw: unknown) => WorkspaceRoutingState
  maxRoutingRules: number
  normalizeGitHubRepos: (raw: unknown) => string[]
  normalizeArchiveMinutes: (raw: unknown) => ArchiveMinutes
}
export const SURF_PREFS_RESTORED = 'nitorel-surf-preferences-restored'
export const SIDEBAR_WIDTH_KEY = 'nitorel-vertical-sidebar-width'
type Folder = CloudLayout['collections']['collections'][number]
type Sidebar = CloudLayout['sidebar']
// A remote folder maps only to an unambiguous equivalent local folder, including its ancestry.
export function mapExpandedFolders(
  remote: readonly Folder[],
  local: readonly Folder[],
  expanded: readonly string[]
): string[] {
  const byRemote = new Map(remote.map((x) => [x.id, x])),
    mapped = new Map<string, string | null>(),
    used = new Set<string>()
  const map = (id: string, depth = 0): string | null => {
    if (mapped.has(id)) return mapped.get(id) ?? null
    const f = byRemote.get(id)
    if (!f || depth > 32) return null
    const parent = f.parentId === null ? null : map(f.parentId, depth + 1)
    if (f.parentId !== null && parent === null) {
      mapped.set(id, null)
      return null
    }
    const eq = (l: Folder) =>
      !used.has(l.id) &&
      l.parentId === parent &&
      l.name === f.name &&
      l.color === f.color &&
      l.createdAt === f.createdAt
    const candidates = local.filter(eq),
      exact = candidates.find((l) => l.id === id)
    const found = exact ?? (candidates.length === 1 ? candidates[0] : undefined)
    const result = found?.id ?? null
    if (result) used.add(result)
    mapped.set(id, result)
    return result
  }
  return expanded.map((id) => map(id)).filter((id): id is string => id !== null)
}
export function planCloudPreferences(
  remote: CloudLayout,
  local: {
    routing: WorkspaceRoutingState
    githubRepos: string[]
    sidebar: Omit<Sidebar, 'width'>
    collections: Folder[]
  },
  workspaceMap: ReadonlyMap<string, string>,
  validWorkspaceIds: ReadonlySet<string>,
  policies: Policies
): {
  routing: WorkspaceRoutingState
  githubRepos: string[]
  sidebar: Omit<Sidebar, 'width'> & { pinnedGridColumns: 4 | 5 | 6 }
  width: number
  archiveMinutes: ArchiveMinutes
  skippedRoutes: number
  skippedRepos: number
  skippedFolders: number
} {
  const { normalizeRoutingState, normalizeGitHubRepos, normalizeArchiveMinutes, maxRoutingRules } =
    policies
  const current = normalizeRoutingState(local.routing),
    rules = [...current.rules]
  let skippedRoutes = 0
  const candidates = normalizeRoutingState(remote.routing).rules
  skippedRoutes += remote.routing.rules.length - candidates.length
  for (const r of candidates) {
    const workspaceId = workspaceMap.get(r.workspaceId)
    if (!workspaceId || !validWorkspaceIds.has(workspaceId)) {
      skippedRoutes++
      continue
    }
    const old = rules.find((x) => x.host === r.host)
    if (old) {
      if (old.workspaceId !== workspaceId) skippedRoutes++
      continue
    }
    if (rules.length >= maxRoutingRules) {
      skippedRoutes++
      continue
    }
    rules.push({ host: r.host, workspaceId })
  }
  const githubRepos = normalizeGitHubRepos([...local.githubRepos, ...remote.githubRepos])
  const reposPresent = new Set(githubRepos.map((x) => x.toLowerCase()))
  const skippedRepos = remote.githubRepos.filter((x) => !reposPresent.has(x.toLowerCase())).length
  const expanded = mapExpandedFolders(
    remote.collections.collections,
    local.collections,
    remote.sidebar.expandedCollectionIds
  )
  const validFolders = new Set(local.collections.map((x) => x.id))
  const sidebar = {
    expandedCollectionIds: [
      ...new Set([
        ...local.sidebar.expandedCollectionIds.filter((x) => validFolders.has(x)),
        ...expanded
      ])
    ],
    collectionsSectionCollapsed: remote.sidebar.collectionsSectionCollapsed,
    localNotebooksCollapsed: remote.sidebar.localNotebooksCollapsed,
    pinnedGridColumns: remote.sidebar.pinnedGridColumns as 4 | 5 | 6
  }
  return {
    routing: { enabled: remote.routing.enabled, rules },
    githubRepos,
    sidebar,
    width: Math.round(Math.max(220, Math.min(420, remote.sidebar.width))),
    archiveMinutes: normalizeArchiveMinutes(remote.archive.minutes),
    skippedRoutes,
    skippedRepos,
    skippedFolders: remote.sidebar.expandedCollectionIds.length - expanded.length
  }
}
// Persist all preference keys before notifying live stores. Best-effort rollback on storage error.
export function persistCloudPreferences(
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
  entries: readonly (readonly [string, string])[]
): void {
  const prior = entries.map(([key]) => [key, storage.getItem(key)] as const),
    written: string[] = []
  try {
    for (const [key, value] of entries) {
      storage.setItem(key, value)
      written.push(key)
    }
  } catch (error) {
    let rollbackFailed = false
    for (const key of written.reverse()) {
      const old = prior.find((x) => x[0] === key)![1]
      try {
        if (old === null) storage.removeItem(key)
        else storage.setItem(key, old)
      } catch {
        rollbackFailed = true
      }
    }
    if (rollbackFailed)
      throw Error(
        pickLang(
          'Ayarlar kısmen yazıldı; yerel depolama geri alınamadı.',
          'Preferences were partially written and local storage could not be rolled back.'
        )
      )
    throw error
  }
}
