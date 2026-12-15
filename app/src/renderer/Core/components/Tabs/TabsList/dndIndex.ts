/**
 * Maps a drop index within a filtered (workspace-visible) tab list to the
 * matching index in the full tab list. Past the end maps to just after the
 * last visible tab.
 */
export function mapVisibleIndexToFull<T>(
  all: readonly T[],
  visible: readonly T[],
  index: number
): number {
  if (visible.length === all.length) return index
  if (index < visible.length) {
    const full = all.indexOf(visible[Math.max(0, index)])
    return full === -1 ? all.length : full
  }
  const last = visible[visible.length - 1]
  return last === undefined ? all.length : all.indexOf(last) + 1
}
