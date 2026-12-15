export const SPLIT_RATIO_STORAGE_KEY = 'nitorel-split-ratio-v1'
export const MIN_SPLIT_RATIO = 25
export const MAX_SPLIT_RATIO = 75
export const DEFAULT_SPLIT_RATIO = 50

export type SplitViewState = {
  secondaryTabId: string | null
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

export function openSplitState(
  current: SplitViewState,
  primaryTabId: string | null,
  secondaryTabId: string
): SplitViewState {
  if (!secondaryTabId || secondaryTabId === primaryTabId) {
    return current
  }
  return {
    ...current,
    secondaryTabId
  }
}

export function closeSplitState(current: SplitViewState): SplitViewState {
  if (current.secondaryTabId === null) return current
  return {
    ...current,
    secondaryTabId: null
  }
}

export function reconcileSplitState(
  current: SplitViewState,
  openTabIds: readonly string[],
  activeTabId: string | null
): SplitViewState {
  if (!current.secondaryTabId) return current
  if (!openTabIds.includes(current.secondaryTabId) || current.secondaryTabId === activeTabId) {
    return {
      ...current,
      secondaryTabId: null
    }
  }
  return current
}
