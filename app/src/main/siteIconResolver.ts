import { app, session } from 'electron'
import { normalizeElectronUserAgent } from './userAgent'
import { promises as fs } from 'fs'
import path from 'path'
import { iconLookupOrigin, pickIconFromHtml } from './siteIconPolicy'

/*
 * Finds the real icon of a site whose /favicon.ico is missing, for collection
 * links, pinned tabs and history rows. The origin's HTML is fetched without
 * cookies, its <link rel="icon"> is read, and the answer is cached per origin
 * in userData so each site is looked up at most every two weeks.
 */

const CACHE_FILE = 'site-icons.json'
const HIT_TTL_MS = 14 * 24 * 3600 * 1000
const MISS_TTL_MS = 24 * 3600 * 1000
const FETCH_TIMEOUT_MS = 6_000
const MAX_HTML_BYTES = 512 * 1024
const MAX_ENTRIES = 2_000

type Entry = { icon: string | null; at: number }

let cache: Map<string, Entry> | null = null
let saveTimer: ReturnType<typeof setTimeout> | null = null
const inflight = new Map<string, Promise<string | null>>()

const cachePath = () => path.join(app.getPath('userData'), CACHE_FILE)

async function loadCache(): Promise<Map<string, Entry>> {
  if (cache) return cache
  cache = new Map()
  try {
    const raw = JSON.parse(await fs.readFile(cachePath(), 'utf8')) as Record<string, Entry>
    for (const [origin, entry] of Object.entries(raw)) {
      if (entry && typeof entry.at === 'number') cache.set(origin, entry)
    }
  } catch {
    // first run or unreadable cache
  }
  return cache
}

function scheduleSave() {
  if (saveTimer) return
  saveTimer = setTimeout(async () => {
    saveTimer = null
    if (!cache) return
    const entries = [...cache.entries()].sort((a, b) => b[1].at - a[1].at).slice(0, MAX_ENTRIES)
    const tmp = `${cachePath()}.${process.pid}.tmp`
    try {
      await fs.writeFile(tmp, JSON.stringify(Object.fromEntries(entries)))
      await fs.rename(tmp, cachePath())
    } catch {
      // cache is best-effort
    }
  }, 2_000)
}

async function readLimited(res: Response): Promise<string> {
  const reader = res.body?.getReader()
  if (!reader) return ''
  const chunks: Uint8Array[] = []
  let total = 0
  while (total < MAX_HTML_BYTES) {
    const { done, value } = await reader.read()
    if (done || !value) break
    chunks.push(value)
    total += value.byteLength
    // The icon links live in <head>; stop once it has been read.
    if (Buffer.from(value).toString('latin1').includes('</head>')) break
  }
  await reader.cancel().catch(() => {})
  return Buffer.concat(chunks).toString('utf8')
}

let iconSession: Electron.Session | null = null

/**
 * A separate in-memory session: Chromium's network stack and a normal browser
 * user agent (some sites refuse bare Node clients), but none of the user's
 * cookies or cache, and nothing written to disk.
 */
function getIconSession(): Electron.Session {
  if (!iconSession) {
    iconSession = session.fromPartition('nitorel-site-icons', { cache: false })
    iconSession.setUserAgent(normalizeElectronUserAgent(iconSession.getUserAgent(), false))
    iconSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))
  }
  return iconSession
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    return await getIconSession().fetch(url, {
      ...init,
      credentials: 'omit',
      redirect: 'follow',
      signal: controller.signal,
      headers: { accept: init.method === 'HEAD' ? 'image/*' : 'text/html', ...(init.headers ?? {}) }
    })
  } finally {
    clearTimeout(timer)
  }
}

async function lookup(origin: string): Promise<string | null> {
  try {
    const res = await fetchWithTimeout(`${origin}/`, { method: 'GET' })
    if (res.ok && /html/i.test(res.headers.get('content-type') ?? '')) {
      const icon = pickIconFromHtml(await readLimited(res), res.url || `${origin}/`)
      if (icon) return icon
    } else {
      await res.body?.cancel().catch(() => {})
    }
  } catch {
    // fall through to /favicon.ico on the final origin
  }
  try {
    const ico = `${origin}/favicon.ico`
    const res = await fetchWithTimeout(ico, { method: 'GET' })
    const ok = res.ok && /^image\//i.test(res.headers.get('content-type') ?? '')
    await res.body?.cancel().catch(() => {})
    return ok ? ico : null
  } catch {
    return null
  }
}

/** Returns the best icon URL for the page's site, or null if it has none. */
export async function resolveSiteIcon(pageUrl: string): Promise<string | null> {
  const origin = iconLookupOrigin(pageUrl)
  if (!origin) return null
  const store = await loadCache()
  const hit = store.get(origin)
  if (hit && Date.now() - hit.at < (hit.icon ? HIT_TTL_MS : MISS_TTL_MS)) return hit.icon

  let pending = inflight.get(origin)
  if (!pending) {
    pending = lookup(origin).finally(() => inflight.delete(origin))
    inflight.set(origin, pending)
  }
  const icon = await pending
  store.set(origin, { icon, at: Date.now() })
  scheduleSave()
  return icon
}
