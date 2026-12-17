/** Pure helpers for the web views' User-Agent (no Electron imports, so tests can load it). */

export const normalizeElectronUserAgent = (current: string, _isGoogleAccounts = false): string => {
  void _isGoogleAccounts
  // Electron puts "<app name>/<version>" between "(KHTML, like Gecko)" and "Chrome/", plus an
  // "Electron/<version>" token. Bot protection (Cloudflare, OpenAI, Google) treats unknown app
  // tokens or HTTP-header/navigator.userAgent mismatches as automation or an embedded WebView,
  // so every site receives the exact same reduced Chrome UA.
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
