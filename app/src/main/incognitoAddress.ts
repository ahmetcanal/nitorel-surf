const SEARCH_TEMPLATES: Record<string, string> = {
  google: 'https://www.google.com/search?q=%s',
  duckduckgo: 'https://duckduckgo.com/?q=%s',
  ecosia: 'https://www.ecosia.org/search?q=%s',
  brave: 'https://search.brave.com/search?q=%s',
  perplexity: 'https://www.perplexity.ai/search?q=%s',
  kagi: 'https://kagi.com/search?q=%s'
}

const BANG_TEMPLATES: Record<string, string> = {
  gh: 'https://github.com/search?q=%s',
  yt: 'https://www.youtube.com/results?search_query=%s',
  mdn: 'https://developer.mozilla.org/en-US/search?q=%s',
  w: 'https://tr.wikipedia.org/w/index.php?search=%s',
  wen: 'https://en.wikipedia.org/w/index.php?search=%s',
  npm: 'https://www.npmjs.com/search?q=%s',
  so: 'https://stackoverflow.com/search?q=%s',
  arch: 'https://wiki.archlinux.org/index.php?search=%s',
  r: 'https://www.reddit.com/search/?q=%s',
  x: 'https://x.com/search?q=%s',
  g: 'https://www.google.com/search?q=%s',
  ddg: 'https://duckduckgo.com/?q=%s'
}

/**
 * Pure URL / search resolver for the Incognito window address bar.
 * Supports bang shortcuts (@gh, !yt, @mdn...) and rejects dangerous schemes.
 */
export function resolveIncognitoAddress(rawInput: string, searchEngine = 'google'): string | null {
  const input = rawInput.trim()
  if (!input) return null

  if (input[0] === '@' || input[0] === '!') {
    const spaceIdx = input.search(/\s/)
    if (spaceIdx > 1) {
      const bangKey = input.slice(1, spaceIdx).toLowerCase()
      const rest = input.slice(spaceIdx + 1).trim()
      if (rest && BANG_TEMPLATES[bangKey]) {
        return BANG_TEMPLATES[bangKey].replace('%s', encodeURIComponent(rest))
      }
    }
  }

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
