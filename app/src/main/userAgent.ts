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

/*
 * Client Hints (`Sec-CH-UA*`) must say what `navigator.userAgentData` says in the page. Electron
 * fills `navigator.userAgentData` (Chromium brands, platform) but sends no `Sec-CH-UA*` headers
 * once the session User-Agent is overridden. Sign-in pages compare the two, so the headers are
 * built here from the same values Chromium uses for `navigator.userAgentData`:
 * the "Chromium" brand plus Chromium's GREASE brand for this major version, never a brand the
 * page cannot see (such as "Google Chrome").
 */

const GREASE_CHARS = [' ', '(', ':', '-', '.', '/', ')', ';', '=', '?', '_']
const GREASE_VERSIONS = ['8', '99', '24']

export type ClientHintBrand = { brand: string; version: string }

/** Chromium's brand list without an embedder brand (components/embedder_support/user_agent_utils.cc). */
export const chromiumBrands = (chromeVersion: string): ClientHintBrand[] => {
  const major = Number.parseInt(chromeVersion.split('.')[0] || '', 10)
  if (!Number.isFinite(major) || major <= 0) return []
  const grease = {
    brand: `Not${GREASE_CHARS[major % GREASE_CHARS.length]}A${GREASE_CHARS[(major + 1) % GREASE_CHARS.length]}Brand`,
    version: GREASE_VERSIONS[major % GREASE_VERSIONS.length]
  }
  const chromium = { brand: 'Chromium', version: String(major) }
  return major % 2 === 0 ? [grease, chromium] : [chromium, grease]
}

/** `navigator.userAgentData.platform` for this OS. */
export const clientHintPlatform = (platform: string = process.platform): string =>
  platform === 'win32'
    ? 'Windows'
    : platform === 'darwin'
      ? 'macOS'
      : platform === 'linux'
        ? 'Linux'
        : ''

const sfString = (value: string) => `"${value.replace(/[\\"]/g, (c) => `\\${c}`)}"`

const clientHintHeaderCache = new Map<string, Record<string, string>>()

/** Chromium's default (low-entropy) Client Hints for a request, matching navigator.userAgentData. */
export const chromiumClientHintHeaders = (
  chromeVersion: string = process.versions?.chrome || '',
  platform: string = process.platform
): Record<string, string> => {
  const cacheKey = `${chromeVersion}\0${platform}`
  const cached = clientHintHeaderCache.get(cacheKey)
  if (cached) return cached

  const brands = chromiumBrands(chromeVersion)
  const os = clientHintPlatform(platform)
  const headers: Record<string, string> =
    !brands.length || !os
      ? {}
      : {
          'Sec-CH-UA': brands
            .map((b) => `${sfString(b.brand)};v=${sfString(b.version)}`)
            .join(', '),
          'Sec-CH-UA-Mobile': '?0',
          'Sec-CH-UA-Platform': sfString(os)
        }
  if (clientHintHeaderCache.size < 32) {
    clientHintHeaderCache.set(cacheKey, headers)
  }
  return headers
}

/** Client Hints are sent to secure origins only, as Chromium does. */
export const sendsClientHints = (targetUrl: string): boolean => {
  if (
    (targetUrl.startsWith('https://') || targetUrl.startsWith('wss://')) &&
    targetUrl.length > 8 &&
    !/\s/.test(targetUrl)
  ) {
    return true
  }
  try {
    const parsed = new URL(targetUrl)
    return (
      parsed.protocol === 'https:' ||
      parsed.protocol === 'wss:' ||
      (parsed.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname))
    )
  } catch {
    return false
  }
}

/**
 * Replaces any `Sec-CH-UA*` header with Chromium's own values for this browser, so the request
 * and `navigator.userAgentData` agree. Other headers are kept as they are.
 */
export const withChromiumClientHints = (
  headers: Record<string, string | string[]>,
  targetUrl: string,
  chromeVersion: string = process.versions?.chrome || '',
  platform: string = process.platform
): Record<string, string | string[]> => {
  const next: Record<string, string | string[]> = {}
  for (const key in headers) {
    if (!key.toLowerCase().startsWith('sec-ch-ua')) {
      next[key] = headers[key]
    }
  }
  if (!sendsClientHints(targetUrl)) return next
  const hints = chromiumClientHintHeaders(chromeVersion, platform)
  for (const key in hints) {
    next[key] = hints[key]
  }
  return next
}

export const normalizeElectronUserAgent = (current: string, _isGoogleAccounts = false): string => {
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
