import { get, writable } from 'svelte/store'
import {
  TAB_GROUPS_KEY,
  normalizeTabGroups,
  addGroup,
  renameGroup,
  toggleGroup,
  removeGroup,
  moveGroupMember,
  type TabGroupsState
} from './tabGroupsModel'
export type { TabGroup } from './tabGroupsModel'
const storage = typeof window !== 'undefined' ? window.localStorage : null
function load() {
  try {
    return normalizeTabGroups(JSON.parse(storage?.getItem(TAB_GROUPS_KEY) ?? 'null'))
  } catch {
    return normalizeTabGroups(null)
  }
}
export const tabGroupsStore = writable(load())
function update(fn: (s: TabGroupsState) => TabGroupsState): boolean {
  const current = get(tabGroupsStore)
  const next = fn(current)
  if (next === current) return false
  try {
    storage?.setItem(TAB_GROUPS_KEY, JSON.stringify(next))
  } catch (error) {
    console.warn('Tab groups could not be saved', error)
    return false
  }
  tabGroupsStore.set(next)
  return true
}
export const createTabGroup = (workspaceId: string, name: string): boolean =>
  update((s) => addGroup(s, crypto.randomUUID(), workspaceId, name))
export const renameTabGroup = (id: string, name: string): boolean =>
  update((s) => renameGroup(s, id, name))
export const toggleTabGroup = (id: string): boolean => update((s) => toggleGroup(s, id))
export const deleteTabGroup = (id: string): boolean => update((s) => removeGroup(s, id))
export const moveTabToGroup = (
  tabId: string,
  target: string | null,
  workspaceId: string
): boolean => update((s) => moveGroupMember(s, tabId, target, workspaceId))
