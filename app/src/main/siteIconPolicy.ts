/*
 * Pure helpers for finding a site's icon. Many sites (bsky.app, linkedin.com,
 * grok.com, gemini.google.com, …) do not serve /favicon.ico and only declare
 * their icon with <link rel="icon">, so the plain /favicon.ico guess shows a
 * blank globe for them.
 */

export type IconCandidate = { href: string; rel: string; sizes: string; type: string }

const LINK_TAG = /<link\b[^>]*>/gi
const ATTR = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&lt;': '<',
  '&gt;': '>'
}

// One pass, so "&amp;lt;" becomes "&lt;" and is never decoded twice.
function decodeEntities(value: string): string {
  return value.replace(/&(?:amp|quot|#39|apos|lt|gt);/g, (entity) => ENTITIES[entity])
}

export function parseIconLinks(html: string): IconCandidate[] {
  // Icons are declared in <head>; never scan a huge body.
  const headEnd = html.search(/<\/head>/i)
  const head = headEnd === -1 ? html.slice(0, 200_000) : html.slice(0, headEnd)
  const out: IconCandidate[] = []
  for (const tag of head.match(LINK_TAG) ?? []) {
    const attrs: Record<string, string> = {}
    for (const m of tag.matchAll(ATTR)) {
      attrs[m[1].toLowerCase()] = decodeEntities(m[3] ?? m[4] ?? m[5] ?? '')
    }
    const rel = (attrs.rel ?? '').toLowerCase()
    const relTokens = rel.split(/\s+/)
    if (!attrs.href) continue
    if (!relTokens.includes('icon') && !relTokens.includes('apple-touch-icon')) continue
    if (relTokens.includes('mask-icon')) continue
    out.push({
      href: attrs.href,
      rel,
      sizes: (attrs.sizes ?? '').toLowerCase(),
      type: (attrs.type ?? '').toLowerCase()
    })
  }
  return out
}

function largestSize(sizes: string): number {
  if (sizes === 'any') return 512
  let best = 0
  for (const m of sizes.matchAll(/(\d+)x(\d+)/g)) best = Math.max(best, Number(m[1]))
  return best
}

/** Sidebar icons are drawn at ~16–32px: prefer scalable or 32–64px icons, then anything. */
export function scoreIcon(c: IconCandidate): number {
  const isSvg = c.type.includes('svg') || /\.svg(\?|#|$)/i.test(c.href)
  const size = largestSize(c.sizes)
  let score = c.rel.split(/\s+/).includes('icon') ? 100 : 40 // apple-touch-icon last
  if (isSvg) score += 60
  else if (size >= 32 && size <= 96) score += 50
  else if (size > 96) score += 30
  else if (size > 0) score += 20
  else score += 10
  return score
}

export function resolveIconHref(href: string, pageUrl: string): string | null {
  try {
    const url = new URL(href, pageUrl)
    if (url.protocol === 'data:') {
      return /^data:image\/(png|x-icon|vnd\.microsoft\.icon|svg\+xml|gif|webp|jpeg);/i.test(
        url.href
      ) && url.href.length < 64_000
        ? url.href
        : null
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    if (url.username || url.password) return null
    return url.href
  } catch {
    return null
  }
}

export function pickIconFromHtml(html: string, pageUrl: string): string | null {
  const ranked = parseIconLinks(html)
    .map((c) => ({ c, score: scoreIcon(c) }))
    .sort((a, b) => b.score - a.score)
  for (const { c } of ranked) {
    const url = resolveIconHref(c.href, pageUrl)
    if (url) return url
  }
  return null
}

/** Hosts Surf must not fetch from the main process (loopback, private and link-local ranges). */
export function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true
  if (host.endsWith('.internal') || host.endsWith('.lan') || host.endsWith('.home.arpa'))
    return true
  const v4 = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/)
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])]
    return (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    )
  }
  if (host.includes(':')) {
    return (
      host === '::1' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80')
    )
  }
  return !host.includes('.')
}

/** The page whose <head> is read for a link: its origin, which is where sites declare the icon. */
export function iconLookupOrigin(pageUrl: string): string | null {
  try {
    const url = new URL(pageUrl)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    if (!url.hostname || isPrivateHost(url.hostname)) return null
    return url.origin
  } catch {
    return null
  }
}
