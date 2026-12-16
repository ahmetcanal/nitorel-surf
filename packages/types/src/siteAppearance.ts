export type ForcedDarkOverrides = Record<string, boolean>

// Private main-to-preload channel; carries only origin + boolean, never executable script.
export const FORCED_DARK_CHANNEL = 'nitorel:forced-dark'

// Counter-invert raster media to preserve image and video colours.
export const FORCED_DARK_CSS = `
  html {
    background-color: white;
    filter: invert(1) hue-rotate(180deg) !important;
  }
  img, video, canvas, iframe {
    filter: invert(1) hue-rotate(180deg) !important;
  }
`

export function siteAppearanceOrigin(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 8192) return null
  try {
    const url = new URL(raw)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null
    return url.origin
  } catch {
    return null
  }
}

export function sanitizeForcedDarkOverrides(raw: unknown): ForcedDarkOverrides {
  const result: ForcedDarkOverrides = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result
  for (const [key, value] of Object.entries(raw).slice(0, 2000)) {
    const origin = siteAppearanceOrigin(key)
    if (origin === key && typeof value === 'boolean') result[origin] = value
  }
  return result
}

export function forcedDarkForUrl(url: unknown, enabled: unknown, overrides: unknown): boolean {
  const origin = siteAppearanceOrigin(url)
  if (!origin) return false
  const sites = sanitizeForcedDarkOverrides(overrides)
  return sites[origin] ?? enabled === true
}

export function setForcedDarkOverride(
  raw: unknown,
  url: unknown,
  value: boolean | null
): ForcedDarkOverrides {
  const sites = sanitizeForcedDarkOverrides(raw)
  const origin = siteAppearanceOrigin(url)
  if (!origin) return sites
  if (value === null) delete sites[origin]
  else if (typeof value === 'boolean') {
    if (Object.keys(sites).length >= 2000 && !(origin in sites)) return sites
    sites[origin] = value
  }
  return sites
}

export function forcedDarkStateForDocument(
  raw: unknown,
  documentUrl: unknown,
  isMainFrame: boolean
): boolean | null {
  if (!isMainFrame || !raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const payload = raw as { origin?: unknown; enabled?: unknown }
  const origin = siteAppearanceOrigin(documentUrl)
  if (!origin || payload.origin !== origin || typeof payload.enabled !== 'boolean') return null
  return payload.enabled
}
