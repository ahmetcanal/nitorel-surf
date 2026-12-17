/** Pure helpers for the web views' User-Agent (no Electron imports, so tests can load it). */

const FIREFOX_PLATFORM_MAP: Record<string, string> = {
  darwin: 'Macintosh; Intel Mac OS X 10.15',
  win32: 'Windows NT 10.0; Win64; x64',
  linux: 'X11; Linux x86_64'
}

/**
 * Firefox desktop User-Agent for accounts.google.com sign-in pages.
 * Google rejects bare Electron/Chromium builds (which expose Chromium without Google Chrome
 * branding in Client Hints). Paired with stripping `Sec-CH-UA*` headers and matching
 * `webContents.setUserAgent(...)`, this lets Google sign-in run natively inside Surf without
 * launching another browser.
 */
export const buildGoogleSignInUserAgent = (
  platform: NodeJS.Platform = process.platform,
  nowMs: number = Date.now()
): string => {
  const platformToken = FIREFOX_PLATFORM_MAP[platform] || FIREFOX_PLATFORM_MAP.linux
  const fxVersion = Math.max(
    128,
    91 + Math.floor((nowMs - 1628553600000) / (4.1 * 7 * 24 * 60 * 60 * 1000))
  )
  return `Mozilla/5.0 (${platformToken}; rv:${fxVersion}.0) Gecko/20100101 Firefox/${fxVersion}.0`
}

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

export const stripClientHintHeaders = <T extends Record<string, string | string[]>>(
  headers: T
): Record<string, string | string[]> => {
  const out: Record<string, string | string[]> = {}
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase().startsWith('sec-ch-ua')) continue
    out[key] = value
  }
  return out
}

export const normalizeElectronUserAgent = (
  current: string,
  isGoogleAccounts = false,
  platform: NodeJS.Platform = process.platform,
  nowMs: number = Date.now()
): string => {
  if (isGoogleAccounts) {
    return buildGoogleSignInUserAgent(platform, nowMs)
  }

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
