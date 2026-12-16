export const TAB_GROUPS_KEY = 'nitorel-open-tab-groups-v1'
export type TabGroup = {
  id: string
  workspaceId: string
  name: string
  collapsed: boolean
  tabIds: string[]
}
export type TabGroupsState = { groups: TabGroup[] }
const validId = (x: unknown): x is string =>
  typeof x === 'string' && x.length > 0 && x.length <= 128
const cleanName = (x: unknown) => (typeof x === 'string' ? x.trim().slice(0, 48) : '')
export function normalizeTabGroups(raw: unknown): TabGroupsState {
  const input = raw as Partial<TabGroupsState> | null
  const groups: TabGroup[] = []
  const ids = new Set<string>(),
    members = new Set<string>()
  if (!Array.isArray(input?.groups)) return { groups }
  for (const g of input.groups.slice(0, 500)) {
    if (!validId(g?.id) || !validId(g.workspaceId) || ids.has(g.id) || !cleanName(g.name)) continue
    ids.add(g.id)
    const tabIds: string[] = []
    for (const id of Array.isArray(g.tabIds) ? g.tabIds.slice(0, 5000) : []) {
      if (!validId(id) || members.has(id)) continue
      members.add(id)
      tabIds.push(id)
    }
    groups.push({
      id: g.id,
      workspaceId: g.workspaceId,
      name: cleanName(g.name),
      collapsed: g.collapsed === true,
      tabIds
    })
  }
  return { groups }
}
export function addGroup(
  s: TabGroupsState,
  id: string,
  workspaceId: string,
  name: string
): TabGroupsState {
  if (
    !validId(id) ||
    !validId(workspaceId) ||
    !cleanName(name) ||
    s.groups.length >= 500 ||
    s.groups.some((g) => g.id === id)
  )
    return s
  return {
    groups: [...s.groups, { id, workspaceId, name: cleanName(name), collapsed: false, tabIds: [] }]
  }
}
export function renameGroup(s: TabGroupsState, id: string, name: string): TabGroupsState {
  const clean = cleanName(name)
  if (!clean || !s.groups.some((g) => g.id === id)) return s
  return { groups: s.groups.map((g) => (g.id === id ? { ...g, name: clean } : g)) }
}
export function toggleGroup(s: TabGroupsState, id: string): TabGroupsState {
  return { groups: s.groups.map((g) => (g.id === id ? { ...g, collapsed: !g.collapsed } : g)) }
}
export function removeGroup(s: TabGroupsState, id: string): TabGroupsState {
  return { groups: s.groups.filter((g) => g.id !== id) }
}
export function moveGroupMember(
  s: TabGroupsState,
  tabId: string,
  target: string | null,
  workspaceId: string
): TabGroupsState {
  if (!validId(tabId) || !validId(workspaceId)) return s
  if (target !== null && !s.groups.some((g) => g.id === target && g.workspaceId === workspaceId))
    return s
  return {
    groups: s.groups.map((g) => ({
      ...g,
      collapsed: g.id === target ? false : g.collapsed,
      tabIds:
        g.id === target
          ? [...g.tabIds.filter((id) => id !== tabId), tabId]
          : g.tabIds.filter((id) => id !== tabId)
    }))
  }
}
