import { writable } from 'svelte/store'
import type { SplitDragPayload } from './splitDragPolicy'

export type SplitDragState = {
  active: boolean
  tabId: string | null
  url: string | null
  title: string
}

const INITIAL_STATE: SplitDragState = {
  active: false,
  tabId: null,
  url: null,
  title: ''
}

export const splitDragStore = writable<SplitDragState>(INITIAL_STATE)

export function startSplitDrag(payload: SplitDragPayload): void {
  const tabId = payload.tabId?.trim() || null
  const url = payload.url?.trim() || null
  if (!tabId && !url) return
  splitDragStore.set({
    active: true,
    tabId,
    url,
    title: payload.title?.trim() || ''
  })
}

export function endSplitDrag(): void {
  splitDragStore.set(INITIAL_STATE)
}

export * from './splitDragPolicy'
