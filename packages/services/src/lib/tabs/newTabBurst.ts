/** Longer than the default key-repeat delay (250 ms on Omarchy), shorter than two deliberate presses. */
export const NEW_TAB_BURST_MS = 300

/**
 * Collapses a burst of "new tab" requests (held or stuck Ctrl+T, events queued while the UI
 * was busy) into the first one. Every suppressed request extends the window, so a burst of any
 * length yields a single tab. `scope` keeps different workspaces independent.
 */
export function createNewTabBurstGuard(now: () => number = () => performance.now()) {
  let pending = false
  let lastScope: string | null = null
  let lastAt = -Infinity

  return async <T>(scope: string, open: () => Promise<T>): Promise<T | undefined> => {
    const sameScope = scope === lastScope
    if (sameScope && (pending || now() - lastAt < NEW_TAB_BURST_MS)) {
      lastAt = now()
      return undefined
    }

    lastScope = scope
    pending = true
    try {
      return await open()
    } finally {
      pending = false
      lastAt = now()
    }
  }
}
