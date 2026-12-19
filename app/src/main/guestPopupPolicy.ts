/** Only ordinary web URLs and blank OAuth bootstrap windows are eligible for guest popups. */
export function isBlockedGuestPopup(url: string): boolean {
  try {
    const parsed = new URL(url)
    if (parsed.href === 'about:blank') return false
    return !['http:', 'https:'].includes(parsed.protocol) || !!parsed.username || !!parsed.password
  } catch {
    return true
  }
}

/** Settings may open only explicitly trusted HTTPS origins, never lookalike prefixes. */
export function isAllowedSettingsLink(url: string, allowedOrigins: readonly string[]): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password &&
      allowedOrigins.includes(parsed.origin)
  } catch {
    return false
  }
}

/**
 * What may be logged about a `window.open`: the origin and how it opens, never the path or
 * query. Sign-in popups carry OAuth `state`, `code` and `login_hint` (an email) in the URL.
 */
export function windowOpenLogSummary(details: {
  url?: unknown
  disposition?: unknown
  frameName?: unknown
  features?: unknown
}): { origin: string; disposition: string; named: boolean; hasFeatures: boolean } {
  let origin = 'invalid'
  if (typeof details.url === 'string') {
    try {
      const parsed = new URL(details.url)
      origin = parsed.origin !== 'null' ? parsed.origin : `${parsed.protocol}…`
    } catch {
      origin = 'invalid'
    }
  }
  return {
    origin,
    disposition: typeof details.disposition === 'string' ? details.disposition : '',
    named: typeof details.frameName === 'string' && details.frameName !== '',
    hasFeatures: typeof details.features === 'string' && details.features !== ''
  }
}
