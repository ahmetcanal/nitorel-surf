import { writable } from 'svelte/store'

export const COMPACT_MODE_STORAGE_KEY = 'nitorel-compact-mode-v1'

export type CompactModeState = {
  enabled: boolean
  hideTopBar: boolean
}

export const DEFAULT_COMPACT_MODE: CompactModeState = {
  enabled: false,
  hideTopBar: false
}

export function loadCompactModeState(storage?: Pick<Storage, 'getItem'> | null): CompactModeState {
  if (!storage) return { ...DEFAULT_COMPACT_MODE }
  try {
    const raw = storage.getItem(COMPACT_MODE_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_COMPACT_MODE }
    const parsed = JSON.parse(raw) as Partial<CompactModeState>
    return {
      enabled: Boolean(parsed?.enabled),
      hideTopBar: Boolean(parsed?.hideTopBar)
    }
  } catch {
    return { ...DEFAULT_COMPACT_MODE }
  }
}

export function saveCompactModeState(
  state: CompactModeState,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  if (!storage) return
  try {
    storage.setItem(COMPACT_MODE_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // ignore quota / storage failures
  }
}

export function toggleCompactModeValue(current: CompactModeState): CompactModeState {
  return {
    ...current,
    enabled: !current.enabled
  }
}

const initialState = loadCompactModeState(
  typeof globalThis !== 'undefined' && 'localStorage' in globalThis ? globalThis.localStorage : null
)

export const compactModeStore = writable<CompactModeState>(initialState)

export function toggleCompactMode(): CompactModeState {
  let next: CompactModeState = initialState
  compactModeStore.update((curr) => {
    next = toggleCompactModeValue(curr)
    saveCompactModeState(
      next,
      typeof globalThis !== 'undefined' && 'localStorage' in globalThis
        ? globalThis.localStorage
        : null
    )
    return next
  })
  return next
}

export function setCompactMode(partial: Partial<CompactModeState>): void {
  compactModeStore.update((curr) => {
    const next: CompactModeState = {
      enabled: partial.enabled ?? curr.enabled,
      hideTopBar: partial.hideTopBar ?? curr.hideTopBar
    }
    saveCompactModeState(
      next,
      typeof globalThis !== 'undefined' && 'localStorage' in globalThis
        ? globalThis.localStorage
        : null
    )
    return next
  })
}
