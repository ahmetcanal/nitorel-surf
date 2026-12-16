import { get, writable } from 'svelte/store'
import { get as getWorkspaceState } from 'svelte/store'
import { workspacesStore } from './workspaces'
import {
  ROUTING_STORAGE_KEY,
  loadRoutingState,
  putWorkspaceRoute,
  type WorkspaceRoutingState
} from './workspaceRoutingModel'

const storage = typeof window !== 'undefined' ? window.localStorage : null
export const workspaceRoutingStore = writable(loadRoutingState(storage))

function update(fn: (state: WorkspaceRoutingState) => WorkspaceRoutingState) {
  const current = get(workspaceRoutingStore)
  const next = fn(current)
  if (next === current) return
  // Persist first so the UI cannot claim a saved rule if persistence throws.
  try {
    storage?.setItem(ROUTING_STORAGE_KEY, JSON.stringify(next))
  } catch (error) {
    console.error('Workspace routing settings could not be saved', error)
    return
  }
  workspaceRoutingStore.set(next)
}

export function setWorkspaceRoutingEnabled(enabled: boolean): void {
  update((state) => (state.enabled === enabled ? state : { ...state, enabled }))
}
export function saveWorkspaceRoute(host: string, workspaceId: string): void {
  if (!getWorkspaceState(workspacesStore).workspaces.some((w) => w.id === workspaceId)) return
  update((state) => putWorkspaceRoute(state, host, workspaceId))
}
export function deleteWorkspaceRoute(host: string): void {
  update((state) => ({ ...state, rules: state.rules.filter((r) => r.host !== host) }))
}
