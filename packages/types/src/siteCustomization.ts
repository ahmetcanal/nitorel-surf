export type SiteCustomization = {
  css: string
  js: string
  cssEnabled: boolean
  jsEnabled: boolean
}
export type SiteCustomizations = Record<string, SiteCustomization>
export const SITE_CODE_MAX = 32768
export const SITE_RULE_MAX = 50
const TOTAL_MAX = 524288

export const emptySiteCustomization = (): SiteCustomization => ({
  css: '',
  js: '',
  cssEnabled: false,
  jsEnabled: false
})

export function customizationOrigin(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 8192) return null
  try {
    const url = new URL(raw)
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password
      ? url.origin
      : null
  } catch {
    return null
  }
}

export function sanitizeSiteCustomizations(raw: unknown): SiteCustomizations {
  const result: SiteCustomizations = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result
  let total = 0
  for (const [key, value] of Object.entries(raw).slice(0, SITE_RULE_MAX)) {
    if (
      customizationOrigin(key) !== key ||
      !value ||
      typeof value !== 'object' ||
      Array.isArray(value)
    )
      continue
    const v = value as Partial<SiteCustomization>
    if (
      typeof v.css !== 'string' ||
      typeof v.js !== 'string' ||
      v.css.length > SITE_CODE_MAX ||
      v.js.length > SITE_CODE_MAX
    )
      continue
    if (total + v.css.length + v.js.length > TOTAL_MAX) continue
    total += v.css.length + v.js.length
    result[key] = {
      css: v.css,
      js: v.js,
      cssEnabled: v.cssEnabled === true,
      jsEnabled: v.jsEnabled === true
    }
  }
  return result
}

export function siteCustomizationForUrl(
  raw: unknown,
  enabled: unknown,
  url: unknown
): SiteCustomization | null {
  if (enabled === false) return null
  const origin = customizationOrigin(url)
  if (!origin) return null
  const rule = sanitizeSiteCustomizations(raw)[origin]
  return rule && ((rule.cssEnabled && rule.css.trim()) || (rule.jsEnabled && rule.js.trim()))
    ? rule
    : null
}

// Only generates source. Never executes user JavaScript in the main or UI renderer.
export function siteStyleSource(origin: string, css: string): string {
  return `(() => { if (window.top !== window || location.origin !== ${JSON.stringify(origin)} || !/^https?:$/.test(location.protocol)) return;
    const style = document.createElement('style');
    style.textContent = ${JSON.stringify(css)};
    (document.head || document.documentElement).appendChild(style);
    if (!style.sheet) console.warn('[Nitorel] Site CSS may have been blocked by page policy');
  })()`
}

export function siteScriptSource(origin: string, js: string): string {
  // Syntax-check the body in isolation; a malformed body cannot escape the guarded wrapper.
  // The function is constructed, never called here.
  new Function(js)
  return `(() => { if (window.top !== window || location.origin !== ${JSON.stringify(origin)} || !/^https?:$/.test(location.protocol)) return;
    try { (function(){\n${js}\n}).call(undefined) } catch (error) { console.warn('[Nitorel] Site script failed', error) }
  })()`
}
