import { pickLang } from '@deta/utils/i18n'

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
    get title(): string {
      return pickLang('Google ile Ara', 'Search with Google')
    },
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
    get title(): string {
      return pickLang('Perplexity Kullan', 'Use Perplexity')
    },
    shortcuts: ['ppx', 'perplexity'],
    getUrl: (query: string) => `https://www.perplexity.ai/?q=${query}`
  },
  {
    key: 'bing',
    get title(): string {
      return pickLang('Bing ile Ara', 'Search with Bing')
    },
    shortcuts: ['bing'],
    getUrl: (query: string) => `https://www.bing.com/search?q=${query}`
  },
  {
    key: 'copilot',
    get title(): string {
      return pickLang('Bing Copilot Kullan', 'Use Bing Copilot')
    },
    shortcuts: ['bing', 'copilot'],
    getUrl: (query: string) =>
      `https://www.bing.com/search?q=${query}&qs=SYC&showconv=1&sendquery=1&FORM=ASCHT2&sp=2&lq=0`
  },
  {
    key: 'duckduckgo',
    get title(): string {
      return pickLang('DuckDuckGo ile Ara', 'Search with DuckDuckGo')
    },
    shortcuts: ['ddgo', 'duckduckgo'],
    getUrl: (query: string) => `https://duckduckgo.com/?q=${query}`
  },
  {
    key: 'ecosia',
    get title(): string {
      return pickLang('Ecosia ile Ara', 'Search with Ecosia')
    },
    shortcuts: ['ecosia'],
    getUrl: (query: string) => `https://www.ecosia.org/search?method=index&q=${query}`
  },
  {
    key: 'brave',
    get title(): string {
      return pickLang('Brave ile Ara', 'Search with Brave')
    },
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
    get title(): string {
      return pickLang('WolframAlpha’da Ara', 'Search WolframAlpha')
    },
    shortcuts: ['wolframalpha'],
    getUrl: (query: string) => `https://www.wolframalpha.com/input?i=${query}`
  },
  {
    key: 'twitter',
    get title(): string {
      return pickLang('X’te (Twitter) Ara', 'Search on X (Twitter)')
    },
    shortcuts: ['tw', 'x.com', 'twitter'],
    getUrl: (query: string) => `https://twitter.com/search?q=${query}&src=typed_query`
  },
  {
    key: 'reddit',
    get title(): string {
      return pickLang('Reddit’te Ara', 'Search on Reddit')
    },
    shortcuts: ['reddit'],
    getUrl: (query: string) => `https://www.reddit.com/search/?q=${query}`
  },
  {
    key: 'unsplash',
    get title(): string {
      return pickLang('Unsplash’te Ara', 'Search on Unsplash')
    },
    shortcuts: ['unsplash'],
    getUrl: (query: string) => `https://unsplash.com/s/photos/${query}`
  },
  {
    key: 'pinterest',
    get title(): string {
      return pickLang('Pinterest’te Ara', 'Search on Pinterest')
    },
    shortcuts: ['pinterest'],
    getUrl: (query: string) => `https://www.pinterest.com/search/pins/?q=${query}&rs=typed`
  },
  {
    key: 'youtube',
    get title(): string {
      return pickLang('YouTube’da Ara', 'Search on YouTube')
    },
    shortcuts: ['yt', 'youtube'],
    getUrl: (query: string) => `https://www.youtube.com/results?search_query=${query}`
  },
  {
    key: 'gmail',
    get title(): string {
      return pickLang('Gmail’de Ara', 'Search in Gmail')
    },
    shortcuts: ['gmail', 'googlemail', 'mail'],
    getUrl: (query: string) => `https://mail.google.com/mail/u/0/#search/${query}`
  },
  {
    key: 'kagi',
    get title(): string {
      return pickLang('Kagi ile Ara', 'Search with Kagi')
    },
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
  {
    shortcut: 'mdn',
    name: 'MDN Web Docs',
    template: 'https://developer.mozilla.org/en-US/search?q=%s'
  },
  {
    shortcut: 'w',
    get name(): string {
      return pickLang('Vikipedi (TR)', 'Wikipedia (TR)')
    },
    template: 'https://tr.wikipedia.org/w/index.php?search=%s'
  },
  {
    shortcut: 'wen',
    name: 'Wikipedia (EN)',
    template: 'https://en.wikipedia.org/w/index.php?search=%s'
  },
  { shortcut: 'npm', name: 'npm', template: 'https://www.npmjs.com/search?q=%s' },
  { shortcut: 'so', name: 'Stack Overflow', template: 'https://stackoverflow.com/search?q=%s' },
  {
    shortcut: 'arch',
    name: 'Arch Wiki',
    template: 'https://wiki.archlinux.org/index.php?search=%s'
  },
  { shortcut: 'r', name: 'Reddit', template: 'https://www.reddit.com/search/?q=%s' },
  { shortcut: 'x', name: 'X', template: 'https://x.com/search?q=%s' },
  { shortcut: 'g', name: 'Google', template: 'https://www.google.com/search?q=%s' },
  { shortcut: 'ddg', name: 'DuckDuckGo', template: 'https://duckduckgo.com/?q=%s' },
  { shortcut: 'ppx', name: 'Perplexity', template: 'https://www.perplexity.ai/search?q=%s' }
]

export const CUSTOM_BANG_PRESETS: readonly SearchBang[] = [
  { shortcut: 'sx', name: 'SearXNG (Local)', template: 'http://localhost:8080/search?q=%s' },
  { shortcut: 'ek', name: 'Ekşi Sözlük', template: 'https://eksisozluk.com/?q=%s' },
  { shortcut: 'tr', name: 'Tureng', template: 'https://tureng.com/tr/turkce-ingilizce/%s' },
  { shortcut: 'doc', name: 'DevDocs', template: 'https://devdocs.io/#q=%s' }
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

export const CUSTOM_SEARCH_ENGINE_KEY = 'custom'

export const CUSTOM_SEARCH_PRESETS: readonly { name: string; url: string }[] = [
  { name: 'SearXNG (localhost:8080)', url: 'http://localhost:8080/search?q=%s' },
  { name: 'SearXNG (localhost:8888)', url: 'http://localhost:8888/search?q=%s' },
  { name: 'Startpage', url: 'https://www.startpage.com/sp/search?query=%s' },
  { name: 'Qwant', url: 'https://www.qwant.com/?q=%s' }
]

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (!host) return false
  if (
    host === 'localhost' ||
    host === '::1' ||
    !host.includes('.') ||
    host.endsWith('.local') ||
    host.endsWith('.lan') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa')
  ) {
    return true
  }
  if (host.includes(':')) {
    return /^(fe80|fc|fd)/.test(host)
  }
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host)
  if (!m) return false
  const a = Number(m[1])
  const b = Number(m[2])
  return (
    a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127)
  )
}

/**
 * Validates a user-configured custom search engine template (e.g. local SearXNG
 * `http://localhost:8080/search?q=%s` or remote `https://searx.example/search?q=%s`).
 * Plain HTTP is allowed only for loopback/LAN hosts; remote hosts require HTTPS.
 */
export function sanitizeCustomSearchUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 1000 || !trimmed.includes('%s')) return null
  const probe = trimmed.replaceAll('%s', 'nitorel')
  try {
    const parsed = new URL(probe)
    if (parsed.username || parsed.password) return null
    if (parsed.protocol === 'https:') {
      return parsed.hostname ? trimmed : null
    }
    if (parsed.protocol === 'http:') {
      return isPrivateOrLocalHostname(parsed.hostname) ? trimmed : null
    }
    return null
  } catch {
    return null
  }
}

export function buildCustomSearchUrl(template: unknown, encodedQuery: string): string | null {
  const safe = sanitizeCustomSearchUrl(template)
  if (!safe) return null
  return safe.replaceAll('%s', encodedQuery)
}

export const getSearchSuggestionEngine = (
  settings: { search_engine?: string; search_suggestions?: boolean } | null | undefined
) => {
  if (settings?.search_suggestions !== true) return null
  if (settings?.search_engine === CUSTOM_SEARCH_ENGINE_KEY) return null
  const engine =
    SEARCH_ENGINES.find((e) => e.key === settings.search_engine) ??
    SEARCH_ENGINES.find((e) => e.key === DEFAULT_SEARCH_ENGINE)
  return engine?.getCompletions ? engine : null
}
