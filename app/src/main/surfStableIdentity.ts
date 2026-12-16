import type { normalizeSurfState } from './surfStatePolicy'
type State = ReturnType<typeof normalizeSurfState>
export type Pair = [local: string, wire: string]
export type IdentityMap = { workspaces: Pair[]; groups: Pair[]; tabs: Pair[] }
const kinds = ['workspaces', 'groups', 'tabs'] as const
const valid = (id: unknown): id is string =>
  typeof id === 'string' &&
  /^[a-zA-Z0-9_-]{1,128}$/.test(id) &&
  !['__proto__', 'constructor', 'prototype'].includes(id)
export const emptyIdentityMap = (): IdentityMap => ({ workspaces: [], groups: [], tabs: [] })
export function validateIdentityMap(raw: unknown): IdentityMap {
  if (!raw || typeof raw !== 'object') throw Error('Invalid sync identity map')
  const output = emptyIdentityMap()
  for (const kind of kinds) {
    const value = (raw as Record<string, unknown>)[kind]
    if (!Array.isArray(value) || value.length > 10000) throw Error('Invalid sync identity list')
    const left = new Set<string>(),
      right = new Set<string>()
    for (const pair of value) {
      if (
        !Array.isArray(pair) ||
        pair.length !== 2 ||
        !valid(pair[0]) ||
        !valid(pair[1]) ||
        left.has(pair[0]) ||
        right.has(pair[1])
      )
        throw Error('Sync identity collision')
      left.add(pair[0])
      right.add(pair[1])
      output[kind].push([pair[0], pair[1]])
    }
  }
  return output
}
// Keep historical reservations. A deleted local identity must not be assigned to a different cloud record.
export function extendIdentityMap(
  previous: IdentityMap,
  imported: unknown,
  remote: State
): IdentityMap {
  const old = validateIdentityMap(previous),
    next = validateIdentityMap(imported)
  for (const kind of kinds) {
    const allowed = new Set(remote[kind].map((x) => x.id)),
      byLocal = new Map(old[kind]),
      byWire = new Map(old[kind].map(([l, w]) => [w, l]))
    for (const [l, w] of next[kind]) {
      if (
        !allowed.has(w) ||
        (byLocal.has(l) && byLocal.get(l) !== w) ||
        (byWire.has(w) && byWire.get(w) !== l)
      )
        throw Error('Sync identity conflict; existing mapping retained')
      if (!byLocal.has(l)) {
        old[kind].push([l, w])
        byLocal.set(l, w)
        byWire.set(w, l)
      }
    }
  }
  return validateIdentityMap(old)
}
// Input is already normalized. The local/native IDs are never modified.
export function wireIdentityState(state: State, raw: IdentityMap): State {
  const map = validateIdentityMap(raw)
  const table = (kind: (typeof kinds)[number]) => {
    const forward = new Map(map[kind]),
      reserved = new Map(map[kind].map(([l, w]) => [w, l]))
    const ids = new Set<string>()
    for (const row of state[kind]) {
      const wire = forward.get(row.id) ?? row.id
      if (ids.has(wire) || (reserved.has(wire) && reserved.get(wire) !== row.id))
        throw Error('Sync identity collision; upload blocked')
      ids.add(wire)
    }
    return (id: string) => forward.get(id) ?? id
  }
  const w = table('workspaces'),
    g = table('groups'),
    t = table('tabs')
  return {
    ...state,
    workspaces: state.workspaces.map((x) => ({ ...x, id: w(x.id) })),
    activeWorkspaceId: w(state.activeWorkspaceId),
    tabs: state.tabs.map((x) => ({ ...x, id: t(x.id), workspaceId: w(x.workspaceId) })),
    groups: state.groups.map((x) => ({
      ...x,
      id: g(x.id),
      workspaceId: w(x.workspaceId),
      tabIds: x.tabIds.map(t)
    })),
    archive: { ...state.archive, ids: state.archive.ids.map(t) },
    routing: {
      ...state.routing,
      rules: state.routing.rules.map((x) => ({ ...x, workspaceId: w(x.workspaceId) }))
    }
  }
}
// Resolve an already imported identity. If it diverged, do not silently duplicate or overwrite it.
export function mappedLocalId(
  map: IdentityMap,
  kind: (typeof kinds)[number],
  wire: string
): string | undefined {
  return map[kind].find((pair) => pair[1] === wire)?.[0]
}
