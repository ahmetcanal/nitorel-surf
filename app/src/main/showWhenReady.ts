/** How long after the page has loaded to wait for the first paint before showing anyway. */
export const FIRST_PAINT_GRACE_MS = 2000

type ShowableWindow = {
  isDestroyed(): boolean
  once(event: 'ready-to-show' | 'closed', listener: () => void): unknown
  webContents: { once(event: 'did-finish-load', listener: () => void): unknown }
}

/**
 * Shows a window that was created hidden, once.
 *
 * `ready-to-show` waits for a first paint, and a hidden window does not always paint one: with
 * some restored tabs the event never comes, and Surf would keep running with no window at all.
 * So a loaded page is shown after a short grace period even without it.
 */
export function showWhenReady(
  window: ShowableWindow,
  show: () => void,
  graceMs = FIRST_PAINT_GRACE_MS
): void {
  let settled = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const settle = () => {
    clearTimeout(timer)
    if (settled) return
    settled = true
    if (!window.isDestroyed()) show()
  }

  window.once('ready-to-show', settle)
  window.once('closed', () => {
    settled = true
    clearTimeout(timer)
  })
  window.webContents.once('did-finish-load', () => {
    if (!settled) timer = setTimeout(settle, graceMs)
  })
}
