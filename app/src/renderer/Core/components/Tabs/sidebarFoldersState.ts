export const SIDEBAR_FOLDERS_STORAGE_KEY = 'nitorel-sidebar-folders-v1'
export const MAX_TAB_FOLDER_DEPTH = 4

export type TabFolderColor = 'amber' | 'teal' | 'violet' | 'rose' | 'ink'

export type SidebarTabFolder = {
  id: string
  name: string
  parentId: string | null
  color: TabFolderColor
  collapsed: boolean
}

export type SidebarFoldersState = {
  folders: SidebarTabFolder[]
  /** Maps open tab ID -> SidebarTabFolder.id */
  tabAssignments: Record<string, string>
  /** Permanent Marks collection IDs expanded in the sidebar tree */
  expandedMarksIds: string[]
  marksSectionCollapsed: boolean
  localNotebooksCollapsed: boolean
}

export type TabFolderTreeNode<TTab> = {
  folder: SidebarTabFolder
  depth: number
  tabs: TTab[]
  children: TabFolderTreeNode<TTab>[]
  totalTabCount: number
}

export type MarksSidebarCollection = {
  id: string
  name: string
  parentId: string | null
  color: string | null
}

export type MarksSidebarBookmark = {
  id: string
  url: string
  title: string
  note: string
  collectionId: string | null
  archived: boolean
}

export type MarksSidebarTreeNode = {
  collection: MarksSidebarCollection
  depth: number
  bookmarks: MarksSidebarBookmark[]
  children: MarksSidebarTreeNode[]
  totalCount: number
}

const VALID_COLORS = new Set<TabFolderColor>(['amber', 'teal', 'violet', 'rose', 'ink'])

export function normalizeTabFolderColor(color: string | null | undefined): TabFolderColor {
  const c = (color ?? '').trim().toLowerCase() as TabFolderColor
  return VALID_COLORS.has(c) ? c : 'amber'
}

export function createEmptySidebarFoldersState(): SidebarFoldersState {
  return {
    folders: [],
    tabAssignments: {},
    expandedMarksIds: [],
    marksSectionCollapsed: false,
    localNotebooksCollapsed: true
  }
}

export function loadSidebarFoldersState(
  storage?: Pick<Storage, 'getItem'> | null
): SidebarFoldersState {
  if (!storage) return createEmptySidebarFoldersState()
  try {
    const raw = storage.getItem(SIDEBAR_FOLDERS_STORAGE_KEY)
    if (!raw) return createEmptySidebarFoldersState()
    const parsed = JSON.parse(raw) as Partial<SidebarFoldersState>
    const folders: SidebarTabFolder[] = Array.isArray(parsed.folders)
      ? parsed.folders
          .filter(
            (f): f is SidebarTabFolder =>
              Boolean(f) &&
              typeof f.id === 'string' &&
              f.id.trim().length > 0 &&
              typeof f.name === 'string' &&
              f.name.trim().length > 0
          )
          .map((f) => ({
            id: f.id.trim(),
            name: f.name.trim().slice(0, 60),
            parentId:
              typeof f.parentId === 'string' && f.parentId.trim() ? f.parentId.trim() : null,
            color: normalizeTabFolderColor(f.color),
            collapsed: f.collapsed === true
          }))
      : []

    const folderIds = new Set(folders.map((f) => f.id))
    const tabAssignments: Record<string, string> = {}
    if (parsed.tabAssignments && typeof parsed.tabAssignments === 'object') {
      for (const [tabId, folderId] of Object.entries(parsed.tabAssignments)) {
        if (typeof tabId === 'string' && typeof folderId === 'string' && folderIds.has(folderId)) {
          tabAssignments[tabId] = folderId
        }
      }
    }

    const expandedMarksIds = Array.isArray(parsed.expandedMarksIds)
      ? Array.from(
          new Set(
            parsed.expandedMarksIds.filter(
              (id): id is string => typeof id === 'string' && id.trim().length > 0
            )
          )
        )
      : []

    return {
      folders,
      tabAssignments,
      expandedMarksIds,
      marksSectionCollapsed: parsed.marksSectionCollapsed === true,
      localNotebooksCollapsed: parsed.localNotebooksCollapsed !== false
    }
  } catch {
    return createEmptySidebarFoldersState()
  }
}

export function saveSidebarFoldersState(
  state: SidebarFoldersState,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  if (!storage) return
  try {
    storage.setItem(SIDEBAR_FOLDERS_STORAGE_KEY, JSON.stringify(state))
  } catch {}
}

export function getFolderDepth(folders: SidebarTabFolder[], folderId: string | null): number {
  if (!folderId) return 0
  const byId = new Map(folders.map((f) => [f.id, f]))
  let depth = 0
  const seen = new Set<string>()
  let cursor: string | null = folderId
  while (cursor && !seen.has(cursor) && depth <= MAX_TAB_FOLDER_DEPTH + 2) {
    seen.add(cursor)
    const node = byId.get(cursor)
    if (!node) break
    depth += 1
    cursor = node.parentId
  }
  return depth
}

export function hasDuplicateTabFolderSibling(
  folders: SidebarTabFolder[],
  name: string,
  parentId: string | null,
  excludeId?: string | null
): boolean {
  const norm = name.trim().toLocaleLowerCase('tr')
  if (!norm) return false
  return folders.some(
    (f) =>
      f.id !== excludeId &&
      (f.parentId ?? null) === (parentId ?? null) &&
      f.name.trim().toLocaleLowerCase('tr') === norm
  )
}

export function createTabFolder(
  state: SidebarFoldersState,
  input: {
    name: string
    parentId?: string | null
    color?: TabFolderColor
    id?: string
  }
):
  | { ok: true; state: SidebarFoldersState; folder: SidebarTabFolder }
  | { ok: false; reason: string } {
  const cleanName = input.name.trim().slice(0, 60)
  if (!cleanName) return { ok: false, reason: 'empty_name' }
  const parentId =
    typeof input.parentId === 'string' && input.parentId.trim() ? input.parentId.trim() : null
  if (parentId) {
    const parent = state.folders.find((f) => f.id === parentId)
    if (!parent) return { ok: false, reason: 'parent_not_found' }
    if (getFolderDepth(state.folders, parentId) >= MAX_TAB_FOLDER_DEPTH) {
      return { ok: false, reason: 'max_depth' }
    }
  }
  if (hasDuplicateTabFolderSibling(state.folders, cleanName, parentId)) {
    return { ok: false, reason: 'duplicate_name' }
  }
  const id =
    input.id?.trim() || `tf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  const folder: SidebarTabFolder = {
    id,
    name: cleanName,
    parentId,
    color: normalizeTabFolderColor(input.color),
    collapsed: false
  }
  // Auto-expand parent when adding a subfolder so the user immediately sees it.
  const nextFolders = state.folders.map((f) =>
    parentId && f.id === parentId ? { ...f, collapsed: false } : f
  )
  nextFolders.push(folder)
  return {
    ok: true,
    folder,
    state: {
      ...state,
      folders: nextFolders
    }
  }
}

export function renameTabFolder(
  state: SidebarFoldersState,
  folderId: string,
  newName: string
): { ok: true; state: SidebarFoldersState } | { ok: false; reason: string } {
  const target = state.folders.find((f) => f.id === folderId)
  if (!target) return { ok: false, reason: 'not_found' }
  const cleanName = newName.trim().slice(0, 60)
  if (!cleanName) return { ok: false, reason: 'empty_name' }
  if (hasDuplicateTabFolderSibling(state.folders, cleanName, target.parentId, folderId)) {
    return { ok: false, reason: 'duplicate_name' }
  }
  return {
    ok: true,
    state: {
      ...state,
      folders: state.folders.map((f) => (f.id === folderId ? { ...f, name: cleanName } : f))
    }
  }
}

export function toggleTabFolderCollapsed(
  state: SidebarFoldersState,
  folderId: string
): SidebarFoldersState {
  return {
    ...state,
    folders: state.folders.map((f) => (f.id === folderId ? { ...f, collapsed: !f.collapsed } : f))
  }
}

/**
 * Deletes a tab folder without closing any tabs:
 * - Tabs inside the deleted folder move back to the parent folder (or ungrouped root).
 * - Child subfolders are promoted up one level to the deleted folder's parent.
 */
export function deleteTabFolder(state: SidebarFoldersState, folderId: string): SidebarFoldersState {
  const target = state.folders.find((f) => f.id === folderId)
  if (!target) return state
  const fallbackParent = target.parentId
  const nextFolders = state.folders
    .filter((f) => f.id !== folderId)
    .map((f) => (f.parentId === folderId ? { ...f, parentId: fallbackParent } : f))

  const nextAssignments: Record<string, string> = {}
  for (const [tabId, assignedFolderId] of Object.entries(state.tabAssignments)) {
    if (assignedFolderId === folderId) {
      if (fallbackParent) nextAssignments[tabId] = fallbackParent
    } else {
      nextAssignments[tabId] = assignedFolderId
    }
  }

  return {
    ...state,
    folders: nextFolders,
    tabAssignments: nextAssignments
  }
}

export function assignTabToFolder(
  state: SidebarFoldersState,
  tabId: string,
  folderId: string | null
): SidebarFoldersState {
  const nextAssignments = { ...state.tabAssignments }
  if (!folderId || !state.folders.some((f) => f.id === folderId)) {
    delete nextAssignments[tabId]
    return { ...state, tabAssignments: nextAssignments }
  }
  nextAssignments[tabId] = folderId
  const nextFolders = state.folders.map((f) => (f.id === folderId ? { ...f, collapsed: false } : f))
  return {
    ...state,
    folders: nextFolders,
    tabAssignments: nextAssignments
  }
}

export function pruneClosedTabs(
  state: SidebarFoldersState,
  openTabIds: Set<string>
): SidebarFoldersState {
  let changed = false
  const nextAssignments: Record<string, string> = {}
  for (const [tabId, folderId] of Object.entries(state.tabAssignments)) {
    if (openTabIds.has(tabId)) {
      nextAssignments[tabId] = folderId
    } else {
      changed = true
    }
  }
  if (!changed) return state
  return { ...state, tabAssignments: nextAssignments }
}

export function toggleMarksFolderExpanded(
  state: SidebarFoldersState,
  collectionId: string
): SidebarFoldersState {
  const exists = state.expandedMarksIds.includes(collectionId)
  return {
    ...state,
    expandedMarksIds: exists
      ? state.expandedMarksIds.filter((id) => id !== collectionId)
      : [...state.expandedMarksIds, collectionId]
  }
}

export function ensureMarksFolderExpanded(
  state: SidebarFoldersState,
  collectionId: string
): SidebarFoldersState {
  if (state.expandedMarksIds.includes(collectionId)) return state
  return {
    ...state,
    expandedMarksIds: [...state.expandedMarksIds, collectionId]
  }
}

export function buildTabFolderTree<TTab extends { id: string }>(
  folders: SidebarTabFolder[],
  openTabs: TTab[],
  tabAssignments: Record<string, string>
): { roots: TabFolderTreeNode<TTab>[]; ungroupedTabs: TTab[] } {
  const byId = new Map(folders.map((f) => [f.id, f]))

  // Cycle & orphan guard
  const effectiveParent = new Map<string, string | null>()
  for (const f of folders) {
    let parent = f.parentId && byId.has(f.parentId) && f.parentId !== f.id ? f.parentId : null
    const seen = new Set<string>([f.id])
    let cursor = parent
    while (cursor) {
      if (seen.has(cursor)) {
        parent = null
        break
      }
      seen.add(cursor)
      const next = byId.get(cursor)?.parentId ?? null
      cursor = next && byId.has(next) ? next : null
    }
    effectiveParent.set(f.id, parent)
  }

  const childrenMap = new Map<string | null, SidebarTabFolder[]>()
  for (const f of folders) {
    const p = effectiveParent.get(f.id) ?? null
    const list = childrenMap.get(p) ?? []
    list.push(f)
    childrenMap.set(p, list)
  }

  const tabsByFolder = new Map<string, TTab[]>()
  const ungroupedTabs: TTab[] = []
  for (const tab of openTabs) {
    const folderId = tabAssignments[tab.id]
    if (folderId && byId.has(folderId)) {
      const list = tabsByFolder.get(folderId) ?? []
      list.push(tab)
      tabsByFolder.set(folderId, list)
    } else {
      ungroupedTabs.push(tab)
    }
  }

  const build = (parentId: string | null, depth: number): TabFolderTreeNode<TTab>[] => {
    const list = childrenMap.get(parentId) ?? []
    return list.map((folder) => {
      const tabs = tabsByFolder.get(folder.id) ?? []
      const children = depth < MAX_TAB_FOLDER_DEPTH ? build(folder.id, depth + 1) : []
      const childTotal = children.reduce((sum, ch) => sum + ch.totalTabCount, 0)
      return {
        folder,
        depth,
        tabs,
        children,
        totalTabCount: tabs.length + childTotal
      }
    })
  }

  return {
    roots: build(null, 0),
    ungroupedTabs
  }
}

export function buildMarksSidebarTree(
  collections: MarksSidebarCollection[],
  items: MarksSidebarBookmark[]
): MarksSidebarTreeNode[] {
  const byId = new Map(collections.map((c) => [c.id, c]))
  const bookmarksByCol = new Map<string, MarksSidebarBookmark[]>()
  for (const item of items) {
    if (item.archived || !item.collectionId) continue
    const list = bookmarksByCol.get(item.collectionId) ?? []
    list.push(item)
    bookmarksByCol.set(item.collectionId, list)
  }

  const effectiveParent = new Map<string, string | null>()
  for (const c of collections) {
    let parent = c.parentId && byId.has(c.parentId) && c.parentId !== c.id ? c.parentId : null
    const seen = new Set<string>([c.id])
    let cursor = parent
    while (cursor) {
      if (seen.has(cursor)) {
        parent = null
        break
      }
      seen.add(cursor)
      const next = byId.get(cursor)?.parentId ?? null
      cursor = next && byId.has(next) ? next : null
    }
    effectiveParent.set(c.id, parent)
  }

  const childrenMap = new Map<string | null, MarksSidebarCollection[]>()
  for (const c of collections) {
    const p = effectiveParent.get(c.id) ?? null
    const list = childrenMap.get(p) ?? []
    list.push(c)
    childrenMap.set(p, list)
  }

  const build = (parentId: string | null, depth: number): MarksSidebarTreeNode[] => {
    const list = childrenMap.get(parentId) ?? []
    return list.map((collection) => {
      const bookmarks = bookmarksByCol.get(collection.id) ?? []
      const children = depth < 6 ? build(collection.id, depth + 1) : []
      const childTotal = children.reduce((sum, ch) => sum + ch.totalCount, 0)
      return {
        collection,
        depth,
        bookmarks,
        children,
        totalCount: bookmarks.length + childTotal
      }
    })
  }

  return build(null, 0)
}
