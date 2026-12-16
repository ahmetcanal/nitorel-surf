/**
 * Pure policy for blocking Chromium's silent background spellcheck dictionary
 * downloads (e.g. `redirector.gvt1.com/edgedl/chrome/dict/*.bdic`) without
 * interfering with normal web browsing.
 */
const DICT_DOWNLOAD_HOSTS = new Set(['redirector.gvt1.com', 'dl.google.com'])

export function isSpellcheckDictionaryDownloadUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl) return false
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return false
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false
  const host = parsed.hostname.toLowerCase()
  const path = parsed.pathname.toLowerCase()
  const isGoogleDictHost =
    DICT_DOWNLOAD_HOSTS.has(host) || host === 'gvt1.com' || host.endsWith('.gvt1.com')
  if (!isGoogleDictHost) return false
  return path.includes('/edgedl/chrome/dict/') || path.endsWith('.bdic')
}
