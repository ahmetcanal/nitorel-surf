import { get, writable } from 'svelte/store'
import {
  clampSplitRatio,
  closeSplitState,
  dissolveSplitGroupState,
  loadSplitViewState,
  reconcileSplitGroupsState,
  removeTabFromSplitGroupsState,
  saveSplitRatio,
  saveSplitViewState,
  setSplitGroupRatioState,
  setSplitGroupSecondaryRatioState,
  swapSplitGroupPanesState,
  tileTabIntoSplitGroup,
  type SplitDropSlot,
  type SplitViewState
} from './splitViewModel'

const storage =
  typeof globalThis !== 'undefined' && 'localStorage' in globalThis ? globalThis.localStorage : null

export const splitViewStore = writable<SplitViewState>(loadSplitViewState(storage))

// Same-object updates still notify subscribers; skip them (see workspaces.ts).
function updateSplit(fn: (curr: SplitViewState) => SplitViewState): void {
  const curr = get(splitViewStore)
  const next = fn(curr)
  if (next !== curr) {
    saveSplitViewState(next, storage)
    splitViewStore.set(next)
  }
}

export function openSplitWithTab(
  primaryTabId: string | null,
  secondaryTabId: string,
  slot: SplitDropSlot = 'right'
): void {
  updateSplit((curr) => tileTabIntoSplitGroup(curr, primaryTabId, secondaryTabId, slot))
}

export function addSplitTab(
  primary: string | null,
  id: string,
  slot: SplitDropSlot = 'bottom-right'
): void {
  updateSplit((curr) => tileTabIntoSplitGroup(curr, primary, id, slot))
}

export function removeSplitTab(id: string): void {
  updateSplit((curr) => removeTabFromSplitGroupsState(curr, id))
}

export function dissolveSplitGroup(groupId: string): void {
  updateSplit((curr) => dissolveSplitGroupState(curr, groupId))
}

export function swapSplitGroupPanes(groupId: string): void {
  updateSplit((curr) => swapSplitGroupPanesState(curr, groupId))
}

export function closeSplitView(groupId?: string): void {
  if (groupId) {
    dissolveSplitGroup(groupId)
    return
  }
  updateSplit((curr) => closeSplitState(curr))
}

export function setSplitRatio(ratio: number, groupId?: string): void {
  const clamped = clampSplitRatio(ratio)
  saveSplitRatio(clamped, storage)
  updateSplit((curr) => {
    if (groupId) return setSplitGroupRatioState(curr, groupId, clamped)
    return curr.ratio === clamped ? curr : { ...curr, ratio: clamped }
  })
}

export function setSplitSecondaryRatio(ratio: number, groupId: string): void {
  const clamped = clampSplitRatio(ratio)
  updateSplit((curr) => setSplitGroupSecondaryRatioState(curr, groupId, clamped))
}

export function reconcileSplitView(
  openTabIds: readonly string[],
  activeTabId?: string | null
): void {
  void activeTabId
  updateSplit((curr) => reconcileSplitGroupsState(curr, openTabIds))
}

export * from './splitViewModel'
