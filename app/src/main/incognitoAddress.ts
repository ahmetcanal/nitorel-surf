const SEARCH_TEMPLATES: Record<string, string> = {
  google: 'https://www.google.com/search?q=%s',
  duckduckgo: 'https://duckduckgo.com/?q=%s',
  ecosia: 'https://www.ecosia.org/search?q=%s',
  brave: 'https://search.brave.com/search?q=%s',
  perplexity: 'https://www.perplexity.ai/search?q=%s',
  kagi: 'https://kagi.com/search?q=%s'
}

/**
 * Pure URL / search resolver for the Incognito window address bar.
 * Rejects dangerous schemes (javascript:, file:, data:, etc.).
 */
export function resolveIncognitoAddress(rawInput: string, searchEngine = 'google'): string | null {
  const input = rawInput.trim()
  if (!input) return null

  if (/^https?:\/\//i.test(input)) {
    try {
      return new URL(input).toString()
    } catch {
      // fall through to search
    }
  }

  // Block dangerous schemes in incognito address bar (javascript:, file:, data:, etc.)
  if (/^[a-z][a-z0-9+.-]*:/i.test(input) && !/^localhost:/i.test(input)) {
    return null
  }

  // Treat bare hostnames like "example.com" or "localhost:3000" as URLs.
  if (
    !/\s/.test(input) &&
    (/^localhost(:\d+)?(\/.*)?$/i.test(input) || /\.[a-z]{2,}(\/|$)/i.test(input))
  ) {
    const scheme = /^localhost/i.test(input) ? 'http://' : 'https://'
    try {
      return new URL(scheme + input).toString()
    } catch {
      // fall through to search
    }
  }

  const template = SEARCH_TEMPLATES[searchEngine] ?? SEARCH_TEMPLATES.google
  return template.replace('%s', encodeURIComponent(input))
}
