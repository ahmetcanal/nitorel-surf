import { get, writable } from 'svelte/store'
import { siteFavicon } from '@deta/utils/browser'

/*
 * Site icons for collection links, pinned tabs and history rows.
 *
 * The first guess is `<origin>/favicon.ico`. When that image fails to load the
 * main process reads the site's <link rel="icon"> (cached there for two weeks)
 * and the answer is kept here per origin, so the right icon shows immediately
 * on the next start.
 */

const STORAGE_KEY = 'nitorel-site-icons-v1'
const MAX_STORED = 1500

type IconMap = Record<string, string | null>

const storage =
  typeof globalThis !== 'undefined' && 'localStorage' in globalThis ? globalThis.localStorage : null

function load(): IconMap {
  try {
    const raw = storage?.getItem(STORAGE_KEY)
    const parsed = raw ? (JSON.parse(raw) as IconMap) : {}
    const out: IconMap = {}
    for (const [origin, icon] of Object.entries(parsed)) {
      if (typeof icon === 'string' && /^(https?:|data:image\/)/i.test(icon)) out[origin] = icon
    }
    return out
  } catch {
    return {}
  }
}

function persist(map: IconMap) {
  try {
    const entries = Object.entries(map).filter(([, icon]) => typeof icon === 'string')
    storage?.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries.slice(-MAX_STORED))))
  } catch {
    // storage full or unavailable
  }
}

export const siteIconsStore = writable<IconMap>(load())

const requested = new Set<string>()

export function iconOrigin(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.origin : null
  } catch {
    return null
  }
}

/** Best icon URL known for this page's site, or '' when there is nothing to try. */
export function siteIconSrc(url: string | null | undefined, map: IconMap): string {
  const origin = iconOrigin(url)
  if (origin && origin in map) return map[origin] ?? ''
  return siteFavicon(url)
}

/** Call from an <img> onerror: asks the main process once per site for its declared icon. */
export function requestSiteIcon(url: string | null | undefined): void {
  const origin = iconOrigin(url)
  if (!origin || requested.has(origin)) return
  requested.add(origin)
  const api = (globalThis as { api?: { resolveSiteIcon?: (u: string) => Promise<string | null> } })
    .api
  if (!api?.resolveSiteIcon) return
  api
    .resolveSiteIcon(url as string)
    .then((icon) => {
      const current = get(siteIconsStore)
      // A resolver answer equal to the failed guess would only fail again.
      const next = icon && icon !== siteFavicon(url) ? icon : null
      if (current[origin] === next) return
      const map = { ...current, [origin]: next }
      siteIconsStore.set(map)
      persist(map)
    })
    .catch(() => {
      siteIconsStore.update((m) => ({ ...m, [origin]: null }))
    })
}
