const MAX_GLANCE_URL_LENGTH = 4096

/**
 * Validates and normalizes a URL for Zen-style Glance link preview.
 * Allows only public/local http(s) URLs without embedded credentials or control chars.
 */
export function normalizeGlanceUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > MAX_GLANCE_URL_LENGTH) return null
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return null

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
  if (!parsed.hostname) return null
  if (parsed.username || parsed.password) return null

  return parsed.toString()
}

export function canOpenInGlance(raw: unknown): boolean {
  return normalizeGlanceUrl(raw) !== null
}
