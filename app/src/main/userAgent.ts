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

/**
 * Aligns Chromium Client Hints (`Sec-CH-UA*`) on `accounts.google.com` with the
 * normalized Chrome User-Agent so bare Electron/Chromium brand lists do not cause
 * immediate OAuth rejections on Windows and Linux.
 */
export const applyChromeClientHintsForGoogle = (
  headers: Record<string, string | string[]>,
  chromeVersion: string = process.versions?.chrome || ''
): Record<string, string | string[]> => {
  const major = chromeVersion.split('.')[0] || '136'
  const full = chromeVersion || `${major}.0.0.0`
  const next: Record<string, string | string[]> = {}
  let hadSecChUa = false
  let hadFullVersionList = false

  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase()
    if (lower === 'sec-ch-ua') {
      hadSecChUa = true
      next[key] = `"Chromium";v="${major}", "Google Chrome";v="${major}", "Not-A.Brand";v="99"`
    } else if (lower === 'sec-ch-ua-full-version-list') {
      hadFullVersionList = true
      next[key] =
        `"Chromium";v="${full}", "Google Chrome";v="${full}", "Not-A.Brand";v="99.0.0.0"`
    } else {
      next[key] = value
    }
  }

  if (!hadSecChUa) {
    next['Sec-CH-UA'] = `"Chromium";v="${major}", "Google Chrome";v="${major}", "Not-A.Brand";v="99"`
  }
  if (hadFullVersionList) {
    // already updated in-place above
  }
  return next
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
