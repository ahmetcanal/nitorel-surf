import { writable, get } from 'svelte/store'
import {
  addWorkspace,
  assignTabWorkspace,
  loadWorkspacesState,
  pruneClosedTabsInState,
  removeWorkspaceFromState,
  renameWorkspaceInState,
  saveWorkspacesState,
  type WorkspaceColor,
  type WorkspaceItem,
  type WorkspacesState
} from './workspacesModel'

const storage =
  typeof globalThis !== 'undefined' && 'localStorage' in globalThis ? globalThis.localStorage : null

export const workspacesStore = writable<WorkspacesState>(loadWorkspacesState(storage))

// svelte/store notifies on every set() of an object, even the same one, and Core
// reads this store inside effects that also write to it. Skipping no-op updates
// keeps those effects from re-running forever.
function updateState(fn: (curr: WorkspacesState) => WorkspacesState): WorkspacesState {
  const curr = get(workspacesStore)
  const next = fn(curr)
  if (next !== curr) {
    saveWorkspacesState(next, storage)
    workspacesStore.set(next)
  }
  return next
}

export function setActiveWorkspace(workspaceId: string): WorkspacesState {
  return updateState((curr) => {
    if (!curr.workspaces.some((w) => w.id === workspaceId)) return curr
    if (curr.activeWorkspaceId === workspaceId) return curr
    return { ...curr, activeWorkspaceId: workspaceId }
  })
}

export function setActiveWorkspaceByIndex(index: number): WorkspaceItem | null {
  const curr = get(workspacesStore)
  const target = curr.workspaces[index]
  if (!target) return null
  setActiveWorkspace(target.id)
  return target
}

export function createNewWorkspace(
  name: string,
  color: WorkspaceColor = 'plum'
): WorkspaceItem | null {
  let created: WorkspaceItem | null = null
  updateState((curr) => {
    const res = addWorkspace(curr, name, color)
    created = res.created
    return res.state
  })
  return created
}

export function renameWorkspace(workspaceId: string, name: string, color?: WorkspaceColor): void {
  updateState((curr) => renameWorkspaceInState(curr, workspaceId, name, color))
}

export function deleteWorkspace(workspaceId: string): void {
  updateState((curr) => removeWorkspaceFromState(curr, workspaceId))
}

export function assignTabToWorkspace(tabId: string, workspaceId?: string): void {
  updateState((curr) => assignTabWorkspace(curr, tabId, workspaceId ?? curr.activeWorkspaceId))
}

export function recordWorkspaceActiveTab(workspaceId: string, tabId: string): void {
  updateState((curr) => {
    if (curr.lastActiveTabByWorkspace[workspaceId] === tabId) return curr
    return {
      ...curr,
      lastActiveTabByWorkspace: {
        ...curr.lastActiveTabByWorkspace,
        [workspaceId]: tabId
      }
    }
  })
}

export function pruneWorkspacesClosedTabs(openTabIds: Iterable<string>): void {
  updateState((curr) => pruneClosedTabsInState(curr, openTabIds))
}

export * from './workspacesModel'
