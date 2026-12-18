/**
 * Sites the ad blocker must never touch. AI chat apps break when any of their
 * requests is cut (ChatGPT shows "Something went wrong"), and Nitorel is our own.
 * Pure module (no Electron imports) so it can be tested with node.
 */
export const ADBLOCK_ALLOWLIST = [
  'nitorel.com',
  'nitorel.surf',
  'feedcrumb.secil.studio',
  'accounts.google.com',
  'apis.google.com',
  'chatgpt.com',
  'openai.com',
  'oaistatic.com',
  'oaiusercontent.com',
  'claude.ai',
  'anthropic.com',
  'gemini.google.com',
  'aistudio.google.com',
  'notebooklm.google.com',
  'perplexity.ai',
  'copilot.microsoft.com',
  'chat.deepseek.com',
  'grok.com',
  'x.ai',
  // X sign-in and its static resources must not be broken by filter lists.
  'x.com',
  'twitter.com',
  'twimg.com',
  'chat.mistral.ai',
  'poe.com'
]

export function hostOf(url: string | undefined | null): string {
  if (!url) return ''
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return ''
  }
}

/** Normalizes a hostname or URL entered by the user for site-level adblock exceptions. */
export function normalizeAllowlistHost(raw: string | undefined | null): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim().toLowerCase()
  if (!trimmed) return null

  let candidate = trimmed
  if (candidate.includes('://')) {
    candidate = hostOf(candidate)
  } else {
    // Strip path/query/port if someone pastes "example.com/path"
    const slashIdx = candidate.indexOf('/')
    if (slashIdx !== -1) candidate = candidate.slice(0, slashIdx)
    const colonIdx = candidate.indexOf(':')
    if (colonIdx !== -1) candidate = candidate.slice(0, colonIdx)
  }

  let start = 0
  let end = candidate.length
  while (start < end && candidate[start] === '.') start++
  while (end > start && candidate[end - 1] === '.') end--
  candidate = candidate.slice(start, end)
  if (!candidate || candidate.length > 253) return null
  if (!/^[a-z0-9.-]+$/.test(candidate) || !candidate.includes('.')) return null
  if (candidate.includes('..')) return null
  return candidate
}

export function sanitizeAllowlistHosts(list: unknown): string[] {
  if (!Array.isArray(list)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of list) {
    const host = normalizeAllowlistHost(typeof item === 'string' ? item : null)
    if (!host || seen.has(host)) continue
    seen.add(host)
    out.push(host)
  }
  return out
}

export function addAllowlistHost(current: readonly string[], raw: string): string[] {
  const host = normalizeAllowlistHost(raw)
  const clean = sanitizeAllowlistHosts(current)
  if (!host || clean.includes(host)) return clean
  return [...clean, host]
}

export function removeAllowlistHost(current: readonly string[], raw: string): string[] {
  const host = normalizeAllowlistHost(raw)
  const clean = sanitizeAllowlistHosts(current)
  if (!host) return clean
  return clean.filter((item) => item !== host)
}

export function isAllowlistedHost(
  host: string,
  list: readonly string[] = ADBLOCK_ALLOWLIST
): boolean {
  if (!host) return false
  return list.some((domain) => host === domain || host.endsWith('.' + domain))
}

/** True when the request itself or the page that made it is on the built-in or user allowlist. */
export function isAdblockExempt(
  requestUrl: string,
  pageUrl?: string | null,
  userAllowlist: readonly string[] = []
): boolean {
  const reqHost = hostOf(requestUrl)
  const pageHost = hostOf(pageUrl)
  if (
    isAllowlistedHost(reqHost, ADBLOCK_ALLOWLIST) ||
    isAllowlistedHost(pageHost, ADBLOCK_ALLOWLIST)
  ) {
    return true
  }
  if (userAllowlist.length === 0) return false
  return isAllowlistedHost(reqHost, userAllowlist) || isAllowlistedHost(pageHost, userAllowlist)
}

// Shared presentation policy: the effective site exception matches the network policy.
export function adblockSiteStatus(
  host: string,
  userAllowlist: readonly string[] = []
): 'builtin' | 'user' | 'inherited' | 'none' {
  if (isAllowlistedHost(host, ADBLOCK_ALLOWLIST)) return 'builtin' as const
  const clean = sanitizeAllowlistHosts(userAllowlist)
  if (clean.includes(host)) return 'user' as const
  if (isAllowlistedHost(host, clean)) return 'inherited' as const
  return 'none' as const
}
