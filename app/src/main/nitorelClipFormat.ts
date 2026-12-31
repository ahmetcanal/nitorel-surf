import { pickLang } from '../shared/lang.mjs'

/** Pure helpers for the Marks web clipper (no Electron imports; tested by scripts/test-nitorel-clip.mjs). */

export type ClipData = {
  url: string
  title: string
  author: string
  published: string
  description: string
  site: string
  image: string
  wordCount: number
  /** Main content as Markdown (Defuddle). */
  content: string
  /** Optional saved page highlights to include as blockquotes. */
  highlights?: string[]
}

export type ClipFormatOptions = {
  frontmatter: boolean
  /** Comma separated, e.g. "clippings, okunacak". */
  tags: string
  /** Clip day, YYYY-MM-DD. */
  created: string
  /** Include word_count and reading_time_min in YAML frontmatter when available. */
  includeReadingStats?: boolean
}

const yaml = (value: string) => JSON.stringify(value)

export function parseTags(tags: string): string[] {
  const seen = new Set<string>()
  for (const raw of tags.split(',')) {
    const tag = raw.trim().replace(/^#/, '').replace(/\s+/g, '-')
    if (tag) seen.add(tag)
  }
  return [...seen]
}

/** `2024-03-05T10:00:00Z` or `March 5, 2024` -> `2024-03-05`; unknown formats stay as they are. */
export function isoDay(value: string): string {
  const v = (value || '').trim()
  if (!v) return ''
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10)
  const t = Date.parse(v)
  if (Number.isNaN(t)) return v
  // Formats without a time parse as local midnight: read the day back in local time too.
  const d = new Date(t)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** The .md file: YAML frontmatter (Obsidian Web Clipper style), title, then the page content. */
export function buildClipMarkdown(clip: ClipData, opts: ClipFormatOptions): string {
  const title = clip.title.trim() || clip.url
  const parts: string[] = []
  if (opts.frontmatter) {
    const lines = ['---', `title: ${yaml(title)}`, `source: ${yaml(clip.url)}`]
    if (clip.author.trim()) lines.push(`author: ${yaml(clip.author.trim())}`)
    const published = isoDay(clip.published)
    if (published) lines.push(`published: ${yaml(published)}`)
    lines.push(`created: ${yaml(opts.created)}`)
    if (clip.description.trim()) lines.push(`description: ${yaml(clip.description.trim())}`)
    if (clip.site.trim()) lines.push(`site: ${yaml(clip.site.trim())}`)
    if (clip.image.trim()) lines.push(`image: ${yaml(clip.image.trim())}`)
    if (opts.includeReadingStats && clip.wordCount > 0) {
      lines.push(`word_count: ${Math.round(clip.wordCount)}`)
      lines.push(`reading_time_min: ${Math.max(1, Math.round(clip.wordCount / 220))}`)
    }
    const tags = parseTags(opts.tags)
    if (tags.length) lines.push('tags:', ...tags.map((t) => `  - ${yaml(t)}`))
    lines.push('---', '')
    parts.push(lines.join('\n'))
  }
  parts.push(`# ${title.replace(/\s+/g, ' ')}\n`)
  const quotes = (clip.highlights ?? []).map((q) => q.replace(/\s+/g, ' ').trim()).filter(Boolean)
  if (quotes.length > 0) {
    parts.push(
      `## ${pickLang('Vurgular', 'Highlights')}\n\n${quotes.map((q) => `> ${q}`).join('\n\n')}\n`
    )
  }
  const body = clip.content.trim()
  parts.push(body ? `${body}\n` : `[${clip.url}](${clip.url})\n`)
  return parts.join('\n')
}

const WINDOWS_RESERVED_DEVICE_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i

/** A file name that works on every OS (including Windows NTFS) and in the vault. */
export function clipFileName(
  title: string,
  fallback = pickLang('Web kırpıntısı', 'Web clipping')
): string {
  const withoutControls = Array.from(title || '', (ch) => {
    const code = ch.charCodeAt(0)
    return code < 32 || code === 127 ? '-' : ch
  }).join('')
  const clean = withoutControls
    .replace(/[\\/:*?"<>|#^[\]]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s-]+|[.\s-]+$/g, '')
    .slice(0, 100)
    .replace(/[.\s-]+$/g, '')
    .trim()
  if (!clean) return fallback
  return WINDOWS_RESERVED_DEVICE_RE.test(clean) ? `${clean}-not` : clean
}

/** `Ad.md`, then `Ad (2).md`, `Ad (3).md`... */
export function numberedName(base: string, n: number): string {
  return n <= 1 ? `${base}.md` : `${base} (${n}).md`
}

/** The short note that goes with the Marks bookmark (the Marks API takes up to 2000 chars). */
export function marksNote(clip: ClipData, savedAs: string[]): string {
  const summary = (clip.description || clip.content.replace(/[#>*_`[\]()!-]+/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400)
  const lines = [clip.title.trim() || clip.url]
  if (summary) lines.push(summary)
  if (savedAs.length) lines.push(`Markdown: ${savedAs.join(' · ')}`)
  return lines.join('\n\n').slice(0, 2000)
}
