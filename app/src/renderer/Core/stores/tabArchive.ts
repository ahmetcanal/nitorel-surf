import { get, writable } from 'svelte/store'
import {
  TAB_ARCHIVE_KEY,
  normalizeArchive,
  normalizeArchiveMinutes,
  addArchivedIds,
  removeArchivedIds,
  type TabArchiveState,
  type ArchiveMinutes
} from './tabArchiveModel'
const storage = typeof window !== 'undefined' ? window.localStorage : null
function load() {
  try {
    return normalizeArchive(JSON.parse(storage?.getItem(TAB_ARCHIVE_KEY) ?? 'null'))
  } catch {
    return normalizeArchive(null)
  }
}
export const tabArchiveStore = writable(load())
function update(fn: (s: TabArchiveState) => TabArchiveState): boolean {
  const current = get(tabArchiveStore),
    next = fn(current)
  if (next === current) return true
  try {
    if (!storage) return false
    storage.setItem(TAB_ARCHIVE_KEY, JSON.stringify(next))
  } catch (error) {
    console.warn('Tab archive could not be persisted', error)
    return false
  }
  tabArchiveStore.set(next)
  return true
}
export const setArchiveMinutes = (minutes: ArchiveMinutes): boolean =>
  update((s) => (s.minutes === minutes ? s : { ...s, minutes: normalizeArchiveMinutes(minutes) }))
// Restoring all should not immediately re-archive the same idle tabs on the next sweep.
const deferredUntil = new Map<string, number>()
export const archiveTabs = (ids: readonly string[]): boolean => {
  const now = performance.now()
  for (const [id, until] of deferredUntil) if (until <= now) deferredUntil.delete(id)
  return update((s) =>
    addArchivedIds(
      s,
      ids.filter((id) => !deferredUntil.has(id))
    )
  )
}
export const restoreArchivedTabs = (ids: readonly string[]): boolean => {
  const current = get(tabArchiveStore)
  const restored = ids.filter((id) => current.ids.includes(id))
  const ok = update((s) => removeArchivedIds(s, ids))
  if (ok)
    for (const id of restored)
      deferredUntil.set(id, performance.now() + Math.max(1, current.minutes) * 60_000)
  return ok
}
