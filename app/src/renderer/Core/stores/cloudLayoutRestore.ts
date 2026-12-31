import { pickLang } from '../../../shared/lang.mjs'
import type { normalizeSurfState } from '../../../main/surfStatePolicy'
import type { WorkspaceItem } from './workspacesModel'
import type { IdentityMap } from '../../../main/surfStableIdentity'
const emptyIdentityMap = (): IdentityMap => ({ workspaces: [], groups: [], tabs: [] })
const mappedLocalId = (map: IdentityMap, kind: keyof IdentityMap, wire: string) =>
  map[kind].find((pair) => pair[1] === wire)?.[0]
import type { TabGroup } from './tabGroupsModel'
export type CloudLayout = ReturnType<typeof normalizeSurfState>
export type LayoutTab = {
  id: string
  workspaceId: string
  url: string
  customTitle: string
  pinned: boolean
  archived: boolean
  groupId: string | null
}
// Pure plan. The caller must still verify the account and current store state before applying.
// Never reuse a remote ID as a local workspace, group, tab, or session identifier.
export function planCloudLayout(
  remote: CloudLayout,
  local: { workspaces: WorkspaceItem[]; groups: TabGroup[]; tabs: LayoutTab[] },
  makeId: () => string,
  identities: IdentityMap = emptyIdentityMap()
): {
  workspaces: WorkspaceItem[]
  groups: TabGroup[]
  tabs: (Omit<LayoutTab, 'id'> & { remoteId: string; existingId: string | null })[]
  workspaceMap: Map<string, string>
  groupMap: Map<string, string>
  activeWorkspaceId: string
} {
  const workspaces: WorkspaceItem[] = [],
    groups: TabGroup[] = [],
    workspaceMap = new Map<string, string>(),
    groupMap = new Map<string, string>()
  const usedWs = new Set<string>(),
    usedGroups = new Set<string>(),
    usedTabs = new Set<string>()
  const occupied = new Set([...local.workspaces, ...local.groups, ...local.tabs].map((x) => x.id))
  const fresh = (prefix: string) => {
    const id = prefix + makeId()
    if (occupied.has(id))
      throw Error(
        pickLang('Yerel kimlik çakışması. Tekrar deneyin.', 'Local ID conflict. Please try again.')
      )
    occupied.add(id)
    return id
  }
  for (const w of remote.workspaces) {
    if (!w.name.trim()) throw Error(pickLang('Boş çalışma alanı adı.', 'Empty workspace name.'))
    const equivalent = (x: WorkspaceItem) =>
      !usedWs.has(x.id) && x.name === w.name && x.color === w.color
    const known = mappedLocalId(identities, 'workspaces', w.id)
    const reserved = new Set(identities.workspaces.map((x) => x[0]))
    const found = known
      ? local.workspaces.find((x) => x.id === known && equivalent(x))
      : (local.workspaces.find((x) => x.id === w.id && !reserved.has(x.id) && equivalent(x)) ??
        local.workspaces.find((x) => !reserved.has(x.id) && equivalent(x)))
    if (known && !found)
      throw Error(
        pickLang(
          'Daha önce eşlenen çalışma alanı değişti veya silindi; otomatik çoğaltılmadı.',
          'A previously mapped workspace was modified or deleted and was not duplicated automatically.'
        )
      )
    const id = found?.id ?? fresh('ws-restore-')
    usedWs.add(id)
    workspaceMap.set(w.id, id)
    if (!found) workspaces.push({ id, name: w.name, color: w.color as WorkspaceItem['color'] })
  }
  if (local.workspaces.length + workspaces.length > 9)
    throw Error(
      pickLang(
        '9 çalışma alanı sınırı aşılır. Önce yerel alanları düzenleyin; hiçbir değişiklik yapılmadı.',
        'Would exceed the 9-workspace limit. Clean up local workspaces first; no changes were made.'
      )
    )
  for (const g of remote.groups) {
    if (!g.name.trim()) throw Error(pickLang('Boş sekme grubu adı.', 'Empty tab group name.'))
    const workspaceId = workspaceMap.get(g.workspaceId)!
    const known = mappedLocalId(identities, 'groups', g.id),
      reserved = new Set(identities.groups.map((x) => x[0]))
    const found = local.groups.find(
      (x) =>
        (known ? x.id === known : !reserved.has(x.id)) &&
        !usedGroups.has(x.id) &&
        x.workspaceId === workspaceId &&
        x.name === g.name &&
        x.collapsed === g.collapsed
    )
    if (known && !found)
      throw Error(
        pickLang(
          'Daha önce eşlenen grup değişti veya silindi; otomatik çoğaltılmadı.',
          'A previously mapped tab group was modified or deleted and was not duplicated automatically.'
        )
      )
    const id = found?.id ?? fresh('group-restore-')
    usedGroups.add(id)
    groupMap.set(g.id, id)
    if (!found) groups.push({ id, workspaceId, name: g.name, collapsed: g.collapsed, tabIds: [] })
  }
  if (local.groups.length + groups.length > 500)
    throw Error(pickLang('Sekme grubu sınırı aşılır.', 'Would exceed the tab group limit.'))
  const membership = new Map<string, string>()
  for (const g of remote.groups) for (const id of g.tabIds) membership.set(id, groupMap.get(g.id)!)
  const archived = new Set(remote.archive.ids)
  const tabs = remote.tabs.map((t) => {
    const workspaceId = workspaceMap.get(t.workspaceId)!,
      groupId = membership.get(t.id) ?? null,
      isArchived = archived.has(t.id)
    // One-to-one exact match. Do not match a local URL with a query, fragment, or different session state.
    const known = mappedLocalId(identities, 'tabs', t.id),
      reserved = new Set(identities.tabs.map((x) => x[0]))
    const match = local.tabs.find(
      (x) =>
        (known ? x.id === known : !reserved.has(x.id)) &&
        !usedTabs.has(x.id) &&
        x.workspaceId === workspaceId &&
        x.url === t.url &&
        x.pinned === t.pinned &&
        x.customTitle === t.customTitle &&
        x.groupId === groupId &&
        x.archived === isArchived
    )
    if (known && !match)
      throw Error(
        pickLang(
          'Daha önce eşlenen sekme değişti veya silindi; otomatik çoğaltılmadı.',
          'A previously mapped tab was modified or deleted and was not duplicated automatically.'
        )
      )
    if (match) usedTabs.add(match.id)
    return {
      remoteId: t.id,
      existingId: match?.id ?? null,
      workspaceId,
      groupId,
      archived: isArchived,
      url: t.url,
      pinned: t.pinned,
      customTitle: t.customTitle
    }
  })
  if (local.tabs.length + tabs.filter((t) => !t.existingId).length > 500)
    throw Error(pickLang('500 web sekmesi sınırı aşılır.', 'Would exceed the 500-tab limit.'))
  return {
    workspaces,
    groups,
    tabs,
    workspaceMap,
    groupMap,
    activeWorkspaceId: workspaceMap.get(remote.activeWorkspaceId)!
  }
}
