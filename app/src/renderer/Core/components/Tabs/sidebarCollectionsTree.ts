import type { SurfCollection, SurfCollectionItem } from '@deta/services/ipc'

export type SidebarCollectionTreeNode = {
  collection: SurfCollection
  depth: number
  items: SurfCollectionItem[]
  children: SidebarCollectionTreeNode[]
  totalCount: number
}

export const SIDEBAR_UI_STORAGE_KEY = 'nitorel-surf-sidebar-ui-v2'

export type PinnedGridColumns = 4 | 5 | 6

export type SidebarUiState = {
  expandedCollectionIds: string[]
  collectionsSectionCollapsed: boolean
  localNotebooksCollapsed: boolean
  pinnedGridColumns: PinnedGridColumns
}

export function normalizePinnedGridColumns(value: unknown): PinnedGridColumns {
  if (value === 4 || value === 5 || value === 6) return value
  return 5
}

export function defaultSidebarUiState(): SidebarUiState {
  return {
    expandedCollectionIds: [],
    collectionsSectionCollapsed: false,
    localNotebooksCollapsed: true,
    pinnedGridColumns: 5
  }
}

export function loadSidebarUiState(storage?: Pick<Storage, 'getItem'> | null): SidebarUiState {
  if (!storage) return defaultSidebarUiState()
  try {
    const raw = storage.getItem(SIDEBAR_UI_STORAGE_KEY)
    if (!raw) return defaultSidebarUiState()
    const parsed = JSON.parse(raw) as Partial<SidebarUiState>
    const expandedCollectionIds = Array.isArray(parsed.expandedCollectionIds)
      ? Array.from(
          new Set(
            parsed.expandedCollectionIds.filter(
              (id): id is string => typeof id === 'string' && id.trim().length > 0
            )
          )
        )
      : []
    return {
      expandedCollectionIds,
      collectionsSectionCollapsed: parsed.collectionsSectionCollapsed === true,
      localNotebooksCollapsed: parsed.localNotebooksCollapsed !== false,
      pinnedGridColumns: normalizePinnedGridColumns(parsed.pinnedGridColumns)
    }
  } catch (err) {
    console.error('[sidebar] stored sidebar UI state is corrupt, using defaults', err)
    return defaultSidebarUiState()
  }
}

export function saveSidebarUiState(
  state: SidebarUiState,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  if (!storage) return
  storage.setItem(SIDEBAR_UI_STORAGE_KEY, JSON.stringify(state))
}

export function toggleCollectionExpanded(state: SidebarUiState, id: string): SidebarUiState {
  const exists = state.expandedCollectionIds.includes(id)
  return {
    ...state,
    expandedCollectionIds: exists
      ? state.expandedCollectionIds.filter((x) => x !== id)
      : [...state.expandedCollectionIds, id]
  }
}

export function ensureCollectionExpanded(state: SidebarUiState, id: string): SidebarUiState {
  if (state.expandedCollectionIds.includes(id)) return state
  return {
    ...state,
    expandedCollectionIds: [...state.expandedCollectionIds, id]
  }
}

export function buildSidebarCollectionsTree(
  collections: readonly SurfCollection[],
  items: readonly SurfCollectionItem[]
): SidebarCollectionTreeNode[] {
  const byId = new Map<string, SurfCollection>()
  for (const col of collections) {
    byId.set(col.id, col)
  }

  const childrenMap = new Map<string | null, SurfCollection[]>()
  for (const col of collections) {
    const parentKey =
      col.parentId && byId.has(col.parentId) && col.parentId !== col.id ? col.parentId : null
    const list = childrenMap.get(parentKey)
    if (list) list.push(col)
    else childrenMap.set(parentKey, [col])
  }

  const itemsByCollection = new Map<string, SurfCollectionItem[]>()
  for (const item of items) {
    if (!item.collectionId) continue
    const list = itemsByCollection.get(item.collectionId)
    if (list) list.push(item)
    else itemsByCollection.set(item.collectionId, [item])
  }

  const visited = new Set<string>()
  const buildLevel = (parentId: string | null, depth: number): SidebarCollectionTreeNode[] => {
    const level = childrenMap.get(parentId) ?? []
    const result: SidebarCollectionTreeNode[] = []
    for (const col of level) {
      if (visited.has(col.id)) continue
      visited.add(col.id)
      const directItems = itemsByCollection.get(col.id) ?? []
      const children = buildLevel(col.id, depth + 1)
      const childCount = children.reduce((sum, child) => sum + child.totalCount, 0)
      result.push({
        collection: col,
        depth,
        items: directItems,
        children,
        totalCount: directItems.length + childCount
      })
    }
    return result
  }

  return buildLevel(null, 0)
}

export function filterSidebarCollectionsTree(
  nodes: readonly SidebarCollectionTreeNode[],
  query: string
): SidebarCollectionTreeNode[] {
  const q = query.trim().toLocaleLowerCase('tr')
  if (!q) return [...nodes]
  const out: SidebarCollectionTreeNode[] = []
  for (const node of nodes) {
    const nameHit = node.collection.name.toLocaleLowerCase('tr').includes(q)
    const matchingItems = nameHit
      ? node.items
      : node.items.filter(
          (item) =>
            item.title.toLocaleLowerCase('tr').includes(q) ||
            item.url.toLocaleLowerCase('tr').includes(q)
        )
    const matchingChildren = filterSidebarCollectionsTree(node.children, q)
    if (nameHit || matchingItems.length > 0 || matchingChildren.length > 0) {
      out.push({
        ...node,
        items: matchingItems,
        children: matchingChildren
      })
    }
  }
  return out
}

export function collectSubtreeLinks(node: SidebarCollectionTreeNode): SurfCollectionItem[] {
  const all = [...node.items]
  for (const child of node.children) {
    all.push(...collectSubtreeLinks(child))
  }
  return all
}

export function getRootBookmarkItems(
  items: readonly SurfCollectionItem[],
  query = ''
): SurfCollectionItem[] {
  const q = query.trim().toLocaleLowerCase('tr')
  return items.filter((item) => {
    if (item.collectionId !== null && item.collectionId !== undefined) return false
    if (!q) return true
    return (
      item.title.toLocaleLowerCase('tr').includes(q) || item.url.toLocaleLowerCase('tr').includes(q)
    )
  })
}

export function isUrlBookmarkedInTarget(
  items: readonly SurfCollectionItem[],
  url: string,
  collectionId: string | null
): SurfCollectionItem | undefined {
  if (!url) return undefined
  let targetKey = url.trim().toLowerCase()
  try {
    const parsed = new URL(url)
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/'
    targetKey = `${parsed.protocol}//${parsed.host.toLowerCase()}${pathname}${parsed.search}`
  } catch {
    targetKey = url.trim().toLowerCase().replace(/\/+$/, '')
  }
  return items.find((item) => {
    if ((item.collectionId ?? null) !== (collectionId ?? null)) return false
    let itemKey = item.url.trim().toLowerCase()
    try {
      const parsed = new URL(item.url)
      const pathname = parsed.pathname.replace(/\/+$/, '') || '/'
      itemKey = `${parsed.protocol}//${parsed.host.toLowerCase()}${pathname}${parsed.search}`
    } catch {
      itemKey = item.url.trim().toLowerCase().replace(/\/+$/, '')
    }
    return itemKey === targetKey
  })
}
