import { session, type WebContents } from 'electron'
import {
  customizationOrigin,
  siteCustomizationForUrl,
  SITE_STYLE_CHANNEL,
  type UserSettings
} from '@deta/types'

const eligibleViews = new WeakSet<WebContents>()

// Called only by native view construction after checking its actual preferences.
export function markSiteCustomizationEligible(contents: WebContents): void {
  eligibleViews.add(contents)
}

export function applySiteCustomization(contents: WebContents, settings: UserSettings): void {
  if (process.env.NITOREL_SURF_DISABLE_SITE_CODE === '1' || contents.isDestroyed()) return
  if (contents.session !== session.fromPartition('persist:horizon')) return
  if (!eligibleViews.has(contents)) return
  const url = contents.getURL()
  const origin = customizationOrigin(url)
  if (!origin) return
  const rule = siteCustomizationForUrl(
    settings.site_customizations,
    settings.site_customizations_enabled,
    url
  )
  // The sandboxed preload checks its own document origin again on receipt.
  try {
    if (!rule) {
      contents.send(SITE_STYLE_CHANNEL, { origin, clear: true })
      return
    }
    contents.send(SITE_STYLE_CHANNEL, { origin, css: rule.css })
  } catch {
    console.warn('[site-customization] CSS could not be delivered')
  }
}
