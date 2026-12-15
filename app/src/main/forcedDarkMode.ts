import type { WebContents } from 'electron'
import { forcedDarkForUrl, type UserSettings } from '@deta/types'

// User stylesheet only. No page JavaScript, debugger attachment, or preference changes.
// Counter-invert raster media to preserve image and video colours.
const DARK_CSS = `
  html {
    background-color: white;
    filter: invert(1) hue-rotate(180deg) !important;
  }
  img, video, canvas, iframe {
    filter: invert(1) hue-rotate(180deg) !important;
  }
`

type State = { key?: string; queue: Promise<void> }
const states = new WeakMap<WebContents, State>()

export function syncForcedDark(contents: WebContents, settings: UserSettings): Promise<void> {
  if (contents.isDestroyed()) return Promise.resolve()
  let state = states.get(contents)
  if (!state) {
    state = { queue: Promise.resolve() }
    states.set(contents, state)
  }
  const current = state
  // Serialise UI updates and navigation events for each native view.
  current.queue = current.queue
    .catch(() => {})
    .then(async () => {
      if (contents.isDestroyed()) return
      if (current.key) {
        const key = current.key
        current.key = undefined
        // A navigation may already have discarded the prior document's stylesheet.
        await contents.removeInsertedCSS(key).catch(() => {})
      }
      if (contents.isDestroyed()) return
      const url = contents.getURL()
      if (!forcedDarkForUrl(url, settings.force_dark_enabled, settings.force_dark_sites)) return
      const key = await contents.insertCSS(DARK_CSS, { cssOrigin: 'user' })
      if (!contents.isDestroyed() && contents.getURL() === url) current.key = key
      else if (!contents.isDestroyed()) await contents.removeInsertedCSS(key).catch(() => {})
    })
    .catch((error) => {
      if (!contents.isDestroyed()) console.warn('[forced-dark] stylesheet update failed', error)
    })
  return current.queue
}
