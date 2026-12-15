import { session, type WebContents } from 'electron'
import {
  customizationOrigin,
  siteCustomizationForUrl,
  siteScriptSource,
  siteStyleSource,
  type UserSettings
} from '@deta/types'

// Distinct from main world (0), Electron preload world (999), and existing reader worlds.
const SITE_CODE_WORLD = 1179
const eligibleViews = new WeakSet<WebContents>()

// Called only by native view construction after checking its actual preferences.
export function markSiteCustomizationEligible(contents: WebContents): void {
  eligibleViews.add(contents)
}

export async function applySiteCustomization(
  contents: WebContents,
  settings: UserSettings
): Promise<void> {
  if (process.env.NITOREL_SURF_DISABLE_SITE_CODE === '1' || contents.isDestroyed()) return
  // Explicitly scope this version to the normal browsing session. No incognito,
  // extension lab, privileged overlays, or future workspace sessions by default.
  if (contents.session !== session.fromPartition('persist:horizon')) return
  if (!eligibleViews.has(contents)) return
  const origin = customizationOrigin(contents.getURL())
  if (!origin) return
  const rule = siteCustomizationForUrl(
    settings.site_customizations,
    settings.site_customizations_enabled,
    contents.getURL()
  )
  if (!rule) return
  if (rule.cssEnabled && rule.css.trim()) {
    try {
      await contents.executeJavaScriptInIsolatedWorld(
        SITE_CODE_WORLD,
        [{ code: siteStyleSource(origin, rule.css) }],
        false
      )
    } catch {
      console.warn('[site-customization] CSS could not be applied')
    }
  }
  if (contents.isDestroyed() || customizationOrigin(contents.getURL()) !== origin) return
  if (rule.jsEnabled && rule.js.trim()) {
    try {
      await contents.executeJavaScriptInIsolatedWorld(
        SITE_CODE_WORLD,
        [{ code: siteScriptSource(origin, rule.js) }],
        false
      )
    } catch {
      console.warn('[site-customization] JS could not be applied')
    }
  }
}
