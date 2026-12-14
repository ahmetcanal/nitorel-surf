/**
 * Sites the ad blocker must never touch. AI chat apps break when any of their
 * requests is cut (ChatGPT shows "Something went wrong"), and Nitorel is our own.
 * Pure module (no Electron imports) so it can be tested with node.
 */
export const ADBLOCK_ALLOWLIST = [
  'nitorel.com',
  'nitorel.surf',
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

export function isAllowlistedHost(host: string, list: string[] = ADBLOCK_ALLOWLIST): boolean {
  if (!host) return false
  return list.some((domain) => host === domain || host.endsWith('.' + domain))
}

/** True when the request itself or the page that made it is on the allowlist. */
export function isAdblockExempt(requestUrl: string, pageUrl?: string | null): boolean {
  return isAllowlistedHost(hostOf(requestUrl)) || isAllowlistedHost(hostOf(pageUrl))
}
