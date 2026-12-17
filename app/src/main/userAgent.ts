/** Pure helpers for the web views' User-Agent (no Electron imports, so tests can load it). */

export const isGoogleAccountsUrl = (targetUrl: string): boolean => {
  try {
    const parsed = new URL(targetUrl)
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname.toLowerCase() === 'accounts.google.com' &&
      !parsed.username &&
      !parsed.password
    )
  } catch {
    return false
  }
}

export const normalizeElectronUserAgent = (
  current: string,
  _isGoogleAccounts = false
): string => {
  void _isGoogleAccounts
  // Electron puts "<app name>/<version>" between "(KHTML, like Gecko)" and "Chrome/", plus an
  // "Electron/<version>" token. Bot protection (Cloudflare, OpenAI, …) treats unknown app
  // tokens as automation, so the UA is reduced to what Chrome itself sends, with the minor
  // version zeroed like Chrome's reduced UA.
  const chrome = process.versions?.chrome || ''
  const reducedChrome = chrome
    ? chrome
        .split('.')
        .map((v, idx) => (idx === 0 ? v : '0'))
        .join('.')
    : ''

  let result = current
    .replace(/\(KHTML, like Gecko\)\s+.*?\s*Chrome\//, '(KHTML, like Gecko) Chrome/')
    .replace(/\s+Electron\/[\d.]+/, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
  if (chrome) result = result.replace(chrome, reducedChrome)

  return result
}
