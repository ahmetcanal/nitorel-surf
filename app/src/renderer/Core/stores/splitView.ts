import { get, writable } from 'svelte/store'
import {
  addSplitState,
  removeSplitState,
  clampSplitRatio,
  closeSplitState,
  loadSplitViewState,
  openSplitState,
  reconcileSplitState,
  saveSplitRatio,
  saveSplitViewState,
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

export function openSplitWithTab(primaryTabId: string | null, secondaryTabId: string): void {
  updateSplit((curr) => openSplitState(curr, primaryTabId, secondaryTabId))
}

export function addSplitTab(primary: string | null, id: string): void {
  updateSplit((curr) => addSplitState(curr, primary, id))
}

export function removeSplitTab(id: string): void {
  updateSplit((curr) => removeSplitState(curr, id))
}

export function closeSplitView(): void {
  updateSplit((curr) => closeSplitState(curr))
}

export function setSplitRatio(ratio: number): void {
  const clamped = clampSplitRatio(ratio)
  saveSplitRatio(clamped, storage)
  updateSplit((curr) => (curr.ratio === clamped ? curr : { ...curr, ratio: clamped }))
}

export function reconcileSplitView(
  openTabIds: readonly string[],
  activeTabId: string | null
): void {
  updateSplit((curr) => reconcileSplitState(curr, openTabIds, activeTabId))
}

export * from './splitViewModel'
