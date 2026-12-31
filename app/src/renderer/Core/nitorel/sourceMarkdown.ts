import { pickLang } from '../../../shared/lang.mjs'

/**
 * Pure helpers for the one-way Surf -> vault export of notebook sources (saved pages, videos and documents).
 * Tested by scripts/test-nitorel-sync.mjs.
 *
 * A source file carries `surf: sayfa`, `surf: video` or `surf: belge` in its frontmatter. The notes sync
 * uses that marker to tell source files apart from notes, so they are never imported back into Surf as notes.
 */

export type SourceKind = 'sayfa' | 'video' | 'belge'

export type SourceDoc = {
  kind: SourceKind
  title: string
  url: string
  author: string
  published: string
  site: string
  image: string
  description: string
  /** Notebook the file lives in, for the header line. */
  notebook: string
  /** Day the source was saved in Surf, YYYY-MM-DD. */
  saved: string
  /** Main content as Markdown (page text or video transcript); may be empty. */
  body: string
}

export type TranscriptPiece = { text: string; start: number }

const yaml = (value: string) => JSON.stringify(value)

/** `2024-03-05T10:00:00Z` -> `2024-03-05`; anything else unparsable stays empty. */
export function dayOf(value: string | null | undefined): string {
  const v = (value || '').trim()
  if (!v) return ''
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10)
  const t = Date.parse(v)
  if (Number.isNaN(t)) return ''
  const d = new Date(t)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function buildSourceMarkdown(doc: SourceDoc): string {
  const title =
    doc.title.replace(/\s+/g, ' ').trim() || doc.url || pickLang('Adsız kaynak', 'Untitled source')
  const lines = ['---', 'type: kaynak', `surf: ${doc.kind}`, `title: ${yaml(title)}`]
  if (doc.url) lines.push(`source: ${yaml(doc.url)}`)
  if (doc.author.trim()) lines.push(`author: ${yaml(doc.author.trim())}`)
  const published = dayOf(doc.published)
  if (published) lines.push(`published: ${yaml(published)}`)
  if (doc.site.trim()) lines.push(`site: ${yaml(doc.site.trim())}`)
  if (doc.image.trim()) lines.push(`image: ${yaml(doc.image.trim())}`)
  if (doc.description.trim()) {
    lines.push(`description: ${yaml(doc.description.replace(/\s+/g, ' ').trim())}`)
  }
  if (doc.saved) lines.push(`created: ${yaml(doc.saved)}`)
  lines.push('tags:', `  - ${yaml('surf/' + doc.kind)}`, '---', '')

  const what = doc.kind === 'video' ? 'video' : doc.kind === 'belge' ? 'belge' : 'sayfa'
  const whatEn = doc.kind === 'video' ? 'Video' : doc.kind === 'belge' ? 'Document' : 'Page'
  const parts = [
    lines.join('\n'),
    `# ${title}\n`,
    pickLang(
      `> Surf'teki "${doc.notebook}" defterinden ${what}. Surf bu dosyayı tek yönlü yazar: ` +
        `burada yaptığın değişiklikler Surf'e dönmez.\n`,
      `> ${whatEn} from the "${doc.notebook}" notebook in Surf. Surf writes this file one-way: ` +
        `changes you make here do not sync back to Surf.\n`
    )
  ]
  if (doc.url) parts.push(`[${doc.url}](${doc.url})\n`)
  const body = doc.body.trim()
  if (body) parts.push(`${body}\n`)
  return parts.join('\n')
}

/** True when the Markdown was written by the source export (not a note). */
export function isSourceMarkdown(markdown: string): boolean {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown)
  if (!m) return false
  return /^surf:\s*["']?(sayfa|video|belge)["']?\s*$/m.test(m[1])
}

/** The `source:` URL of a source file, or null. */
export function sourceUrlOf(markdown: string): string | null {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown)
  if (!m) return null
  const line = /^source:\s*(.+)$/m.exec(m[1])
  if (!line) return null
  const raw = line[1].trim()
  try {
    return raw.startsWith('"') ? (JSON.parse(raw) as string) : raw
  } catch {
    return null
  }
}

function timestamp(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const pad = (n: number) => String(n).padStart(2, '0')
  const h = Math.floor(s / 3600)
  const mm = pad(Math.floor((s % 3600) / 60))
  return h > 0 ? `${h}:${mm}:${pad(s % 60)}` : `${mm}:${pad(s % 60)}`
}

function linkAt(url: string, seconds: number): string {
  try {
    const u = new URL(url)
    u.searchParams.set('t', `${Math.floor(seconds)}s`)
    return u.toString()
  } catch {
    return ''
  }
}

/**
 * Transcript as Markdown: a `## Transkript` section, one paragraph per ~`every` seconds, each
 * starting with a timestamp that links to that moment of the video.
 */
export function transcriptMarkdown(url: string, pieces: TranscriptPiece[], every = 60): string {
  const paragraphs: string[] = []
  let start = -1
  let text: string[] = []
  const flush = () => {
    const joined = text.join(' ').replace(/\s+/g, ' ').trim()
    if (joined) {
      const link = linkAt(url, start)
      const stamp = link ? `[${timestamp(start)}](${link})` : timestamp(start)
      paragraphs.push(`**${stamp}** ${joined}`)
    }
    text = []
  }
  for (const piece of pieces) {
    if (start < 0) start = piece.start
    else if (piece.start - start >= every) {
      flush()
      start = piece.start
    }
    text.push(piece.text)
  }
  flush()
  return paragraphs.length
    ? `${pickLang('## Transkript', '## Transcript')}\n\n${paragraphs.join('\n\n')}`
    : ''
}
