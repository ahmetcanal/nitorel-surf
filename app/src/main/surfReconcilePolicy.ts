import type { normalizeSurfState } from './surfStatePolicy'
export type State = ReturnType<typeof normalizeSurfState>
// Keep referentially related data in one unit; never mix foreign tab/workspace IDs.
const units = ['layout', 'collections', 'sidebar', 'github'] as const
type Unit = (typeof units)[number]
const labels: Record<Unit, string> = {
  layout: 'Sekmeler/alanlar/gruplar/arşiv/rotalar',
  collections: 'Koleksiyonlar',
  sidebar: 'Sidebar görünümü',
  github: 'GitHub tercihleri'
}
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const pick = (s: State, u: Unit): unknown => {
  switch (u) {
    case 'layout':
      return [s.workspaces, s.activeWorkspaceId, s.tabs, s.groups, s.archive, s.routing]
    case 'collections':
      return s.collections
    case 'sidebar':
      return s.sidebar
    case 'github':
      return s.githubRepos
  }
}
export type ReconcilePlan = {
  kind: 'converged' | 'etag-only' | 'review'
  localOnly: Unit[]
  remoteOnly: Unit[]
  conflicts: Unit[]
  common: Unit[]
  message: string
}
/** The baseline is the last acknowledged canonical snapshot, not the latest observed remote. */
export function planSurfReconcile(base: State, local: State, remote: State): ReconcilePlan {
  const localOnly: Unit[] = [],
    remoteOnly: Unit[] = [],
    conflicts: Unit[] = [],
    common: Unit[] = []
  for (const u of units) {
    const b = pick(base, u),
      l = pick(local, u),
      r = pick(remote, u)
    if (equal(l, r)) {
      if (!equal(b, l)) common.push(u)
      continue
    }
    if (equal(b, r)) localOnly.push(u)
    else if (equal(b, l)) remoteOnly.push(u)
    else conflicts.push(u)
  }
  // Expanded folder references depend on collection identity. Flag cross-section changes too.
  if (
    (localOnly.includes('collections') && remoteOnly.includes('sidebar')) ||
    (remoteOnly.includes('collections') && localOnly.includes('sidebar'))
  ) {
    for (const u of ['collections', 'sidebar'] as const) {
      if (!conflicts.includes(u)) conflicts.push(u)
    }
  }
  const kind = equal(local, remote) ? 'converged' : equal(base, remote) ? 'etag-only' : 'review'
  const names = (v: Unit[]) => v.map((x) => labels[x]).join(', ') || 'yok'
  const message =
    kind === 'converged'
      ? 'Yerel ve R2 düzeni eşit.'
      : kind === 'etag-only'
        ? 'R2 içeriği değişmemiş; sürüm doğrulandı.'
        : `R2 ayrışması — yerel: ${names(localOnly)}; bulut: ${names(remoteOnly)}; çakışma: ${names(conflicts)}. Otomatik kayıt durdu; iki kopya korundu.`
  return { kind, localOnly, remoteOnly, conflicts, common, message }
}
