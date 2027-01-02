/**
 * Shared academic & research citation formatter for Web pages, Web highlights, and PDFs.
 * Supports APA 7th, BibTeX (@misc), and Markdown Footnote formats.
 * Zero Electron imports so it can be used in renderer, main, and `node --test`.
 */

export type CitationStyle = 'apa' | 'bibtex' | 'footnote'

export interface CitationInput {
  title: string
  url?: string
  quote?: string
  author?: string
  published?: string
  site?: string
  pageNumber?: number
  accessedDate?: string
  lang?: 'tr' | 'en'
}

function cleanSingleLine(raw: unknown, maxLen = 300): string {
  if (typeof raw !== 'string') return ''
  return raw.replace(/\s+/g, ' ').trim().slice(0, maxLen)
}

function extractYear(published?: string, fallbackDate?: string): string {
  const fromPub = published ? /\b(19\d{2}|20\d{2})\b/.exec(published)?.[1] : undefined
  if (fromPub) return fromPub
  const fromFallback = fallbackDate ? /\b(19\d{2}|20\d{2})\b/.exec(fallbackDate)?.[1] : undefined
  return fromFallback || String(new Date().getFullYear())
}

function extractHost(url?: string): string {
  if (!url) return ''
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

function makeBibtexKey(author: string, title: string, year: string): string {
  const baseSource = author || title || 'source'
  const slug =
    baseSource
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .split(/\s+/)[0] || 'source'
  return `${slug}${year}`
}

function escapeBibtex(value: string): string {
  return value.replace(/[{}]/g, '')
}

export function formatCitation(style: CitationStyle, input: CitationInput): string {
  const lang = input.lang === 'en' ? 'en' : 'tr'
  const title =
    cleanSingleLine(input.title, 240) || (lang === 'en' ? 'Untitled source' : 'Başlıksız kaynak')
  const url = cleanSingleLine(input.url, 600)
  const quote = cleanSingleLine(input.quote, 2000)
  const author = cleanSingleLine(input.author, 160)
  const site = cleanSingleLine(input.site, 120) || extractHost(url)
  const today = input.accessedDate || new Date().toISOString().slice(0, 10)
  const year = extractYear(input.published, today)
  const pageNum =
    typeof input.pageNumber === 'number' &&
    Number.isFinite(input.pageNumber) &&
    input.pageNumber > 0
      ? Math.floor(input.pageNumber)
      : undefined
  const pageLabel = pageNum ? (lang === 'en' ? `p. ${pageNum}` : `s. ${pageNum}`) : ''

  if (style === 'bibtex') {
    const key = makeBibtexKey(author, title, year)
    const lines = [
      `@misc{${key},`,
      ...(author ? [`  author = {${escapeBibtex(author)}},`] : []),
      `  title = {${escapeBibtex(title)}},`,
      `  year = {${year}},`,
      ...(site ? [`  howpublished = {${escapeBibtex(site)}},`] : []),
      ...(pageNum ? [`  pages = {${pageNum}},`] : []),
      ...(url && /^https?:\/\//i.test(url) ? [`  url = {${url}},`] : []),
      `  note = {${lang === 'en' ? 'Accessed' : 'Erişim'}: ${today}}`,
      `}`
    ]
    const bib = lines.join('\n')
    return quote ? `> “${quote}”\n\n\`\`\`bibtex\n${bib}\n\`\`\`` : bib
  }

  if (style === 'apa') {
    const who = author || site || title
    const hasDistinctTitle = who !== title
    const parts: string[] = [`${who} (${year}).`]
    if (hasDistinctTitle) parts.push(`${title}.`)
    if (site && site !== who) parts.push(`${site}.`)
    if (pageLabel) parts.push(`(${pageLabel}).`)
    if (url && /^https?:\/\//i.test(url)) parts.push(url)
    const ref = parts.join(' ').replace(/\s+/g, ' ').trim()
    return quote
      ? `“${quote}” (${who}, ${year}${pageLabel ? `, ${pageLabel}` : ''}).\n\n${ref}`
      : ref
  }

  // Markdown footnote
  const sourceLink = url && /^https?:\/\//i.test(url) ? `[${title}](${url})` : title
  const metaBits = [author, site && site !== author ? site : '', pageLabel, today].filter(Boolean)
  const footnoteBody = `${sourceLink}${metaBits.length ? ` — ${metaBits.join(' · ')}` : ''}`
  if (quote) {
    return `> “${quote}”[^1]\n\n[^1]: ${footnoteBody}`
  }
  return `${title}[^1]\n\n[^1]: ${footnoteBody}`
}
