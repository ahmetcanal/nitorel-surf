import { pickLang, type AppLanguage } from '../../../shared/lang.mjs'

export const WORKSPACES_STORAGE_KEY = 'nitorel-workspaces-v1'

export type WorkspaceColor = 'amber' | 'ocean' | 'sage' | 'rose' | 'plum'

export const WORKSPACE_COLORS: Record<WorkspaceColor, { hex: string; label: string }> = {
  amber: {
    hex: '#c9853e',
    get label(): string {
      return pickLang('Kehribar', 'Amber')
    }
  },
  ocean: {
    hex: '#4982a5',
    get label(): string {
      return pickLang('Okyanus', 'Ocean')
    }
  },
  sage: {
    hex: '#4f8a6e',
    get label(): string {
      return pickLang('Adaçayı', 'Sage')
    }
  },
  rose: {
    hex: '#b85c6b',
    get label(): string {
      return pickLang('Gül', 'Rose')
    }
  },
  plum: {
    hex: '#7c629c',
    get label(): string {
      return pickLang('Erik', 'Plum')
    }
  }
}

export function getWorkspaceColorLabel(color: WorkspaceColor, lang?: AppLanguage): string {
  switch (color) {
    case 'amber':
      return pickLang('Kehribar', 'Amber', lang)
    case 'ocean':
      return pickLang('Okyanus', 'Ocean', lang)
    case 'sage':
      return pickLang('Adaçayı', 'Sage', lang)
    case 'rose':
      return pickLang('Gül', 'Rose', lang)
    case 'plum':
      return pickLang('Erik', 'Plum', lang)
  }
}

export type WorkspaceItem = {
  id: string
  name: string
  color: WorkspaceColor
}

export type WorkspacesState = {
  workspaces: WorkspaceItem[]
  activeWorkspaceId: string
  tabWorkspaceMap: Record<string, string>
  lastActiveTabByWorkspace: Record<string, string>
}

export const DEFAULT_WORKSPACES: WorkspaceItem[] = [
  {
    id: 'ws-general',
    get name(): string {
      return pickLang('Genel', 'General')
    },
    color: 'amber'
  },
  {
    id: 'ws-research',
    get name(): string {
      return pickLang('Araştırma', 'Research')
    },
    color: 'ocean'
  },
  {
    id: 'ws-work',
    get name(): string {
      return pickLang('İş', 'Work')
    },
    color: 'sage'
  }
]

export function createDefaultWorkspacesState(): WorkspacesState {
  return {
    workspaces: DEFAULT_WORKSPACES.map((w) => ({ ...w })),
    activeWorkspaceId: DEFAULT_WORKSPACES[0].id,
    tabWorkspaceMap: {},
    lastActiveTabByWorkspace: {}
  }
}

function normalizeColor(raw: unknown): WorkspaceColor {
  if (typeof raw === 'string' && raw in WORKSPACE_COLORS) {
    return raw as WorkspaceColor
  }
  return 'amber'
}

export function loadWorkspacesState(storage?: Pick<Storage, 'getItem'> | null): WorkspacesState {
  if (!storage) return createDefaultWorkspacesState()
  try {
    const raw = storage.getItem(WORKSPACES_STORAGE_KEY)
    if (!raw) return createDefaultWorkspacesState()
    const parsed = JSON.parse(raw) as Partial<WorkspacesState>
    const list = Array.isArray(parsed.workspaces)
      ? parsed.workspaces
          .filter((w): w is WorkspaceItem => Boolean(w && typeof w.id === 'string' && w.id.trim()))
          .map((w) => ({
            id: w.id.trim(),
            name:
              typeof w.name === 'string' && w.name.trim()
                ? w.name.trim().slice(0, 32)
                : pickLang('Alan', 'Space'),
            color: normalizeColor(w.color)
          }))
      : []
    if (list.length === 0) return createDefaultWorkspacesState()
    const validIds = new Set(list.map((w) => w.id))
    const activeWorkspaceId =
      typeof parsed.activeWorkspaceId === 'string' && validIds.has(parsed.activeWorkspaceId)
        ? parsed.activeWorkspaceId
        : list[0].id

    const tabWorkspaceMap: Record<string, string> = {}
    if (parsed.tabWorkspaceMap && typeof parsed.tabWorkspaceMap === 'object') {
      for (const [tabId, wsId] of Object.entries(parsed.tabWorkspaceMap)) {
        if (typeof wsId === 'string' && validIds.has(wsId)) {
          tabWorkspaceMap[tabId] = wsId
        }
      }
    }

    const lastActiveTabByWorkspace: Record<string, string> = {}
    if (parsed.lastActiveTabByWorkspace && typeof parsed.lastActiveTabByWorkspace === 'object') {
      for (const [wsId, tabId] of Object.entries(parsed.lastActiveTabByWorkspace)) {
        if (validIds.has(wsId) && typeof tabId === 'string' && tabId.trim()) {
          lastActiveTabByWorkspace[wsId] = tabId
        }
      }
    }

    return {
      workspaces: list,
      activeWorkspaceId,
      tabWorkspaceMap,
      lastActiveTabByWorkspace
    }
  } catch {
    return createDefaultWorkspacesState()
  }
}

export function saveWorkspacesState(
  state: WorkspacesState,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  if (!storage) return
  try {
    storage.setItem(WORKSPACES_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // ignore storage errors
  }
}

export function addWorkspace(
  state: WorkspacesState,
  name: string,
  color: WorkspaceColor = 'plum',
  id?: string
): { state: WorkspacesState; created: WorkspaceItem | null } {
  const cleanName = name.trim().slice(0, 32)
  if (!cleanName || state.workspaces.length >= 9) {
    return { state, created: null }
  }
  const wsId =
    id?.trim() || `ws-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  const created: WorkspaceItem = {
    id: wsId,
    name: cleanName,
    color: normalizeColor(color)
  }
  return {
    created,
    state: {
      ...state,
      workspaces: [...state.workspaces, created],
      activeWorkspaceId: created.id
    }
  }
}

export function renameWorkspaceInState(
  state: WorkspacesState,
  workspaceId: string,
  name: string,
  color?: WorkspaceColor
): WorkspacesState {
  const cleanName = name.trim().slice(0, 32)
  if (!cleanName) return state
  return {
    ...state,
    workspaces: state.workspaces.map((w) =>
      w.id === workspaceId
        ? { ...w, name: cleanName, color: color ? normalizeColor(color) : w.color }
        : w
    )
  }
}

export function removeWorkspaceFromState(
  state: WorkspacesState,
  workspaceId: string
): WorkspacesState {
  if (state.workspaces.length <= 1) return state
  const remaining = state.workspaces.filter((w) => w.id !== workspaceId)
  if (remaining.length === state.workspaces.length) return state
  const fallbackId = remaining[0].id
  const nextMap: Record<string, string> = {}
  for (const [tabId, wsId] of Object.entries(state.tabWorkspaceMap)) {
    nextMap[tabId] = wsId === workspaceId ? fallbackId : wsId
  }
  const nextLast = { ...state.lastActiveTabByWorkspace }
  delete nextLast[workspaceId]
  return {
    workspaces: remaining,
    activeWorkspaceId:
      state.activeWorkspaceId === workspaceId ? fallbackId : state.activeWorkspaceId,
    tabWorkspaceMap: nextMap,
    lastActiveTabByWorkspace: nextLast
  }
}

export function assignTabWorkspace(
  state: WorkspacesState,
  tabId: string,
  workspaceId: string
): WorkspacesState {
  if (!state.workspaces.some((w) => w.id === workspaceId)) return state
  if (state.tabWorkspaceMap[tabId] === workspaceId) return state
  return {
    ...state,
    tabWorkspaceMap: {
      ...state.tabWorkspaceMap,
      [tabId]: workspaceId
    }
  }
}

export function getTabWorkspaceId(state: WorkspacesState, tabId: string): string {
  const assigned = state.tabWorkspaceMap[tabId]
  if (assigned && state.workspaces.some((w) => w.id === assigned)) {
    return assigned
  }
  return state.workspaces[0]?.id ?? DEFAULT_WORKSPACES[0].id
}

export function isTabInActiveWorkspace(
  state: WorkspacesState,
  tabId: string,
  pinned: boolean
): boolean {
  if (pinned) return true
  return getTabWorkspaceId(state, tabId) === state.activeWorkspaceId
}

export function pruneClosedTabsInState(
  state: WorkspacesState,
  openTabIds: Iterable<string>
): WorkspacesState {
  const openSet = new Set(openTabIds)
  let changed = false
  const nextMap: Record<string, string> = {}
  for (const [tabId, wsId] of Object.entries(state.tabWorkspaceMap)) {
    if (openSet.has(tabId)) {
      nextMap[tabId] = wsId
    } else {
      changed = true
    }
  }
  const nextLast: Record<string, string> = {}
  for (const [wsId, tabId] of Object.entries(state.lastActiveTabByWorkspace)) {
    if (openSet.has(tabId)) {
      nextLast[wsId] = tabId
    } else {
      changed = true
    }
  }
  if (!changed) return state
  return {
    ...state,
    tabWorkspaceMap: nextMap,
    lastActiveTabByWorkspace: nextLast
  }
}
