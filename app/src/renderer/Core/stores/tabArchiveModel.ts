export const TAB_ARCHIVE_KEY = 'nitorel-tab-archive-v1'
export const ARCHIVE_MINUTES = [0, 1, 15, 30, 60, 1440, 10080] as const
export type ArchiveMinutes = (typeof ARCHIVE_MINUTES)[number]
export type TabArchiveState = { minutes: ArchiveMinutes; ids: string[] }
const MAX_IDS = 10000
const validId = (id: unknown): id is string =>
  typeof id === 'string' && id.length > 0 && id.length <= 128
export function normalizeArchiveMinutes(raw: unknown): ArchiveMinutes {
  return typeof raw === 'number' && (ARCHIVE_MINUTES as readonly number[]).includes(raw)
    ? (raw as ArchiveMinutes)
    : 0
}
export function normalizeArchive(raw: unknown): TabArchiveState {
  const input = raw as Partial<TabArchiveState> | null
  return {
    minutes: normalizeArchiveMinutes(input?.minutes),
    ids: Array.isArray(input?.ids) ? [...new Set(input.ids.filter(validId))].slice(0, MAX_IDS) : []
  }
}
export type ArchiveObservation = {
  tabId: string
  sleeping: boolean
  state: string
  idleMs: number | null
  observedBlockers: readonly string[]
}
// Classification only: never authorizes discarding, even if no blockers are reported.
export function archiveCandidates(
  state: TabArchiveState,
  observations: readonly ArchiveObservation[]
): string[] {
  if (!state.minutes || state.ids.length >= MAX_IDS) return []
  const existing = new Set(state.ids)
  const result: string[] = []
  for (const tab of observations) {
    if (
      !validId(tab.tabId) ||
      existing.has(tab.tabId) ||
      tab.state !== 'background' ||
      typeof tab.idleMs !== 'number' ||
      !Number.isFinite(tab.idleMs) ||
      tab.idleMs < state.minutes * 60_000
    )
      continue
    // A sleeping tab has already been unloaded by the independent memory-saver policy.
    // An unmounted but otherwise unobserved tab is not an eligible candidate.
    if (tab.observedBlockers.some((reason) => !(reason === 'not-mounted' && tab.sleeping))) continue
    result.push(tab.tabId)
    existing.add(tab.tabId)
    if (existing.size >= MAX_IDS) break
  }
  return result
}
export function addArchivedIds(state: TabArchiveState, ids: readonly string[]): TabArchiveState {
  const next = [...new Set([...state.ids, ...ids.filter(validId)])].slice(0, MAX_IDS)
  return next.length === state.ids.length ? state : { ...state, ids: next }
}
export function removeArchivedIds(state: TabArchiveState, ids: readonly string[]): TabArchiveState {
  const remove = new Set(ids),
    next = state.ids.filter((id) => !remove.has(id))
  return next.length === state.ids.length ? state : { ...state, ids: next }
}
