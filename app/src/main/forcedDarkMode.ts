import type { WebContents } from 'electron'
import {
  FORCED_DARK_CHANNEL,
  forcedDarkForUrl,
  siteAppearanceOrigin,
  type UserSettings
} from '@deta/types'

/**
 * Delivers forced-dark state over the isolated main-to-preload IPC channel so
 * toggling ON and OFF updates the live page immediately without relying on
 * Electron's `removeInsertedCSS` (which leaves inserted stylesheets active in
 * Electron 42) and without executing page JavaScript.
 */
export function syncForcedDark(contents: WebContents, settings: UserSettings): Promise<void> {
  if (contents.isDestroyed()) return Promise.resolve()
  const url = contents.getURL()
  const origin = siteAppearanceOrigin(url)
  if (!origin) return Promise.resolve()
  const enabled = forcedDarkForUrl(url, settings.force_dark_enabled, settings.force_dark_sites)
  try {
    contents.send(FORCED_DARK_CHANNEL, { origin, enabled })
  } catch (error) {
    if (!contents.isDestroyed()) console.warn('[forced-dark] stylesheet update failed', error)
  }
  return Promise.resolve()
}
