export const DEFAULT_SEARCH_ENGINE = 'google'
export const SEARCH_ENGINES: {
  key: string
  title: string
  shortcuts: string[]
  getUrl: (query: string) => string
  getCompletions?: (query: string) => Promise<string[]>
}[] = [
  {
    key: 'google',
    title: 'Google ile Ara',
    shortcuts: ['gg', 'google'],
    getUrl: (query: string) => `https://www.google.com/search?q=${query}`,
    getCompletions: async (query: string) => {
      // Prefer the main-process isolated suggestion fetcher (avoids renderer CSP blocks
      // and never attaches user cookies).
      const api = (globalThis as { window?: { api?: Record<string, any> } }).window?.api
      if (typeof api?.getSearchSuggestions === 'function') {
        const items = await api.getSearchSuggestions(query)
        return Array.isArray(items) ? items : []
      }
      // @ts-ignore
      const data = await window.api.fetchJSON(
        `https://suggestqueries.google.com/complete/search?client=firefox&q=${encodeURIComponent(
          query
        )}`,
        {
          // HACK: this is needed to get Google to properly encode the suggestions, without this Umlaute are not encoded properly
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36'
          }
        }
      )
      return data[1]
    }
  },
  {
    key: 'perplexity',
    title: 'Perplexity Kullan',
    shortcuts: ['ppx', 'perplexity'],
    getUrl: (query: string) => `https://www.perplexity.ai/?q=${query}`
  },
  {
    key: 'bing',
    title: 'Bing ile Ara',
    shortcuts: ['bing'],
    getUrl: (query: string) => `https://www.bing.com/search?q=${query}`
  },
  {
    key: 'copilot',
    title: 'Bing Copilot Kullan',
    shortcuts: ['bing', 'copilot'],
    getUrl: (query: string) =>
      `https://www.bing.com/search?q=${query}&qs=SYC&showconv=1&sendquery=1&FORM=ASCHT2&sp=2&lq=0`
  },
  {
    key: 'duckduckgo',
    title: 'DuckDuckGo ile Ara',
    shortcuts: ['ddgo', 'duckduckgo'],
    getUrl: (query: string) => `https://duckduckgo.com/?q=${query}`
  },
  {
    key: 'ecosia',
    title: 'Ecosia ile Ara',
    shortcuts: ['ecosia'],
    getUrl: (query: string) => `https://www.ecosia.org/search?method=index&q=${query}`
  },
  {
    key: 'brave',
    title: 'Brave ile Ara',
    shortcuts: ['brave'],
    getUrl: (query: string) => `https://search.brave.com/search?source=web&q=${query}`
  },
  /*{
        key: 'startpage',
        title: 'Startpage ile Ara',
        shortcuts: ['startpage'],
        getUrl: (query: string) => `https://www.startpage.com/sp/search?query=${query}`
      },*/
  {
    key: 'wolframalpha',
    title: 'WolframAlpha’da Ara',
    shortcuts: ['wolframalpha'],
    getUrl: (query: string) => `https://www.wolframalpha.com/input?i=${query}`
  },
  {
    key: 'twitter',
    title: 'X’te (Twitter) Ara',
    shortcuts: ['tw', 'x.com', 'twitter'],
    getUrl: (query: string) => `https://twitter.com/search?q=${query}&src=typed_query`
  },
  {
    key: 'reddit',
    title: 'Reddit’te Ara',
    shortcuts: ['reddit'],
    getUrl: (query: string) => `https://www.reddit.com/search/?q=${query}`
  },
  {
    key: 'unsplash',
    title: 'Unsplash’te Ara',
    shortcuts: ['unsplash'],
    getUrl: (query: string) => `https://unsplash.com/s/photos/${query}`
  },
  {
    key: 'pinterest',
    title: 'Pinterest’te Ara',
    shortcuts: ['pinterest'],
    getUrl: (query: string) => `https://www.pinterest.com/search/pins/?q=${query}&rs=typed`
  },
  {
    key: 'youtube',
    title: 'YouTube’da Ara',
    shortcuts: ['yt', 'youtube'],
    getUrl: (query: string) => `https://www.youtube.com/results?search_query=${query}`
  },
  {
    key: 'gmail',
    title: 'Gmail’de Ara',
    shortcuts: ['gmail', 'googlemail', 'mail'],
    getUrl: (query: string) => `https://mail.google.com/mail/u/0/#search/${query}`
  },
  {
    key: 'kagi',
    title: 'Kagi ile Ara',
    shortcuts: ['kagi'],
    getUrl: (query: string) => `https://kagi.com/search?q=${query}`
  }
]

/**
 * The engine to ask for search suggestions while typing, or null when nothing may be sent.
 *
 * Suggestions are opt-in (`search_suggestions`), and only the engine the user picked is
 * ever asked: an engine without completions means no suggestions, never a fallback to
 * another provider.
 */
export interface SearchBang {
  shortcut: string
  name: string
  template: string
}

export const BUILT_IN_SEARCH_BANGS: readonly SearchBang[] = [
  { shortcut: 'gh', name: 'GitHub', template: 'https://github.com/search?q=%s' },
  { shortcut: 'yt', name: 'YouTube', template: 'https://www.youtube.com/results?search_query=%s' },
  { shortcut: 'mdn', name: 'MDN Web Docs', template: 'https://developer.mozilla.org/en-US/search?q=%s' },
  { shortcut: 'w', name: 'Vikipedi (TR)', template: 'https://tr.wikipedia.org/w/index.php?search=%s' },
  { shortcut: 'wen', name: 'Wikipedia (EN)', template: 'https://en.wikipedia.org/w/index.php?search=%s' },
  { shortcut: 'npm', name: 'npm', template: 'https://www.npmjs.com/search?q=%s' },
  { shortcut: 'so', name: 'Stack Overflow', template: 'https://stackoverflow.com/search?q=%s' },
  { shortcut: 'arch', name: 'Arch Wiki', template: 'https://wiki.archlinux.org/index.php?search=%s' },
  { shortcut: 'r', name: 'Reddit', template: 'https://www.reddit.com/search/?q=%s' },
  { shortcut: 'x', name: 'X', template: 'https://x.com/search?q=%s' },
  { shortcut: 'g', name: 'Google', template: 'https://www.google.com/search?q=%s' },
  { shortcut: 'ddg', name: 'DuckDuckGo', template: 'https://duckduckgo.com/?q=%s' },
  { shortcut: 'ppx', name: 'Perplexity', template: 'https://www.perplexity.ai/search?q=%s' }
]

export function sanitizeCustomSearchBangs(raw: unknown): SearchBang[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: SearchBang[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const rawShortcut = typeof rec.shortcut === 'string' ? rec.shortcut.trim().toLowerCase() : ''
    const shortcut = rawShortcut.replace(/^[@!]+/, '')
    const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 48) : ''
    const template = typeof rec.template === 'string' ? rec.template.trim() : ''
    if (!shortcut || !/^[a-z0-9_-]{1,20}$/.test(shortcut) || seen.has(shortcut)) continue
    if (!/^https?:\/\//i.test(template) || !template.includes('%s')) continue
    seen.add(shortcut)
    out.push({ shortcut, name: name || shortcut.toUpperCase(), template })
  }
  return out
}

/**
 * Resolves bang shortcuts like `@gh electron` or `!yt lo-fi` to a target URL.
 * Returns null if the query does not begin with a known bang prefix.
 */
export function resolveSearchBang(
  rawQuery: string,
  customBangs?: readonly SearchBang[] | null
): string | null {
  const trimmed = String(rawQuery ?? '').trim()
  if (!trimmed || (trimmed[0] !== '@' && trimmed[0] !== '!')) return null
  const spaceIdx = trimmed.search(/\s/)
  if (spaceIdx <= 1) return null
  const key = trimmed.slice(1, spaceIdx).toLowerCase()
  const rest = trimmed.slice(spaceIdx + 1).trim()
  if (!rest) return null

  const pool = [...sanitizeCustomSearchBangs(customBangs), ...BUILT_IN_SEARCH_BANGS]
  const match = pool.find((b) => b.shortcut === key)
  if (!match) return null
  return match.template.replace('%s', encodeURIComponent(rest))
}

export const getSearchSuggestionEngine = (
  settings: { search_engine?: string; search_suggestions?: boolean } | null | undefined
) => {
  if (settings?.search_suggestions !== true) return null
  const engine =
    SEARCH_ENGINES.find((e) => e.key === settings.search_engine) ??
    SEARCH_ENGINES.find((e) => e.key === DEFAULT_SEARCH_ENGINE)
  return engine?.getCompletions ? engine : null
}
