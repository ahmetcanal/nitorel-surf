export const SPLIT_RATIO_STORAGE_KEY = 'nitorel-split-ratio-v1'
export const SPLIT_LAYOUT_STORAGE_KEY = 'nitorel-split-layout-v1'
export const MIN_SPLIT_RATIO = 25
export const MAX_SPLIT_RATIO = 75
export const DEFAULT_SPLIT_RATIO = 50

export type SplitViewState = {
  secondaryTabId: string | null
  extraTabIds?: string[]
  ratio: number
}

export function clampSplitRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return DEFAULT_SPLIT_RATIO
  return Math.max(MIN_SPLIT_RATIO, Math.min(MAX_SPLIT_RATIO, Math.round(ratio * 10) / 10))
}

export function loadSplitRatio(storage?: Pick<Storage, 'getItem'> | null): number {
  if (!storage) return DEFAULT_SPLIT_RATIO
  try {
    const raw = Number(storage.getItem(SPLIT_RATIO_STORAGE_KEY))
    return Number.isFinite(raw) ? clampSplitRatio(raw) : DEFAULT_SPLIT_RATIO
  } catch {
    return DEFAULT_SPLIT_RATIO
  }
}

export function saveSplitRatio(ratio: number, storage?: Pick<Storage, 'setItem'> | null): void {
  if (!storage) return
  try {
    storage.setItem(SPLIT_RATIO_STORAGE_KEY, String(clampSplitRatio(ratio)))
  } catch {
    // ignore storage errors
  }
}

export function loadSplitViewState(storage?: Pick<Storage, 'getItem'> | null): SplitViewState {
  const fallbackRatio = loadSplitRatio(storage)
  if (!storage) return { secondaryTabId: null, ratio: fallbackRatio }
  try {
    const raw = storage.getItem(SPLIT_LAYOUT_STORAGE_KEY)
    if (!raw) return { secondaryTabId: null, ratio: fallbackRatio }
    const parsed = JSON.parse(raw) as Partial<SplitViewState>
    const ratio =
      typeof parsed.ratio === 'number' && Number.isFinite(parsed.ratio)
        ? clampSplitRatio(parsed.ratio)
        : fallbackRatio
    const ids = [
      typeof parsed.secondaryTabId === 'string' ? parsed.secondaryTabId : null,
      ...(Array.isArray(parsed.extraTabIds)
        ? parsed.extraTabIds.filter((id): id is string => typeof id === 'string')
        : [])
    ].filter((id): id is string => Boolean(id))
    const unique = [...new Set(ids)].slice(0, 3)
    return {
      secondaryTabId: unique[0] ?? null,
      ...(unique.length > 1 ? { extraTabIds: unique.slice(1) } : {}),
      ratio
    }
  } catch {
    return { secondaryTabId: null, ratio: fallbackRatio }
  }
}

export function saveSplitViewState(
  state: SplitViewState,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  if (!storage) return
  try {
    const ids = getSplitTabIds(state)
    const payload: SplitViewState = {
      secondaryTabId: ids[0] ?? null,
      ...(ids.length > 1 ? { extraTabIds: ids.slice(1) } : {}),
      ratio: clampSplitRatio(state.ratio)
    }
    storage.setItem(SPLIT_LAYOUT_STORAGE_KEY, JSON.stringify(payload))
    storage.setItem(SPLIT_RATIO_STORAGE_KEY, String(payload.ratio))
  } catch {
    // ignore storage errors
  }
}

export function openSplitState(
  current: SplitViewState,
  primaryTabId: string | null,
  secondaryTabId: string
): SplitViewState {
  if (!secondaryTabId || secondaryTabId === primaryTabId) {
    return current
  }
  return withSplitTabs(current, [
    secondaryTabId,
    ...getSplitTabIds(current).filter(
      (id) => id !== current.secondaryTabId && id !== primaryTabId && id !== secondaryTabId
    )
  ])
}

export function closeSplitState(current: SplitViewState): SplitViewState {
  return withSplitTabs(current, [])
}

export function reconcileSplitState(
  current: SplitViewState,
  openTabIds: readonly string[],
  activeTabId: string | null
): SplitViewState {
  const valid = new Set(openTabIds)
  return withSplitTabs(
    current,
    getSplitTabIds(current).filter((id) => id !== activeTabId && valid.has(id))
  )
}

/** Primary plus at most three distinct secondary panes. */
export function getSplitTabIds(state: SplitViewState): string[] {
  return [
    ...new Set(
      [state.secondaryTabId, ...(state.extraTabIds ?? [])].filter((id): id is string => Boolean(id))
    )
  ].slice(0, 3)
}

function withSplitTabs(current: SplitViewState, raw: string[]): SplitViewState {
  const ids = [...new Set(raw.filter(Boolean))].slice(0, 3)
  const previous = getSplitTabIds(current)
  if (ids.length === previous.length && ids.every((id, i) => id === previous[i])) return current
  const rest = { ...current }
  delete rest.extraTabIds
  return {
    ...rest,
    secondaryTabId: ids[0] ?? null,
    ...(ids.length > 1 ? { extraTabIds: ids.slice(1) } : {})
  }
}

export function addSplitState(
  current: SplitViewState,
  primary: string | null,
  id: string
): SplitViewState {
  if (!primary || !id || primary === id) return current
  const ids = getSplitTabIds(current)
  if (ids.includes(id) || ids.length >= 3) return current
  return withSplitTabs(current, [...ids, id])
}

export function removeSplitState(current: SplitViewState, id: string): SplitViewState {
  return withSplitTabs(
    current,
    getSplitTabIds(current).filter((value) => value !== id)
  )
}

export function splitPaneGeometry(
  index: number,
  count: number
): { x: string; y: string; width: string; height: string } {
  // 3: full-height primary on left; 4: 2x2. Gaps are reserved outside native views.
  const right = index % 2 === 1 || (count === 3 && index > 0)
  const bottom = count === 3 ? index === 2 : index >= 2
  const fullHeight = count === 3 && index === 0
  return {
    x: right ? 'calc(50% + 3px)' : '0px',
    y: bottom ? 'calc(50% + 3px)' : '0px',
    width: 'calc(50% - 3px)',
    height: fullHeight ? '100%' : 'calc(50% - 3px)'
  }
}
