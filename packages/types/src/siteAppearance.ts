export type ForcedDarkOverrides = Record<string, boolean>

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
