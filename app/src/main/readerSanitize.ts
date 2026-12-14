/**
 * Pure text and URL helpers for Reader Mode.
 * Article DOM sanitization itself runs inside the browser via DOMParser + element allowlist,
 * while these pure helpers are shared and unit-tested with Node.
 */

const TEXT_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}

export function escapeReaderText(value: string): string {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => TEXT_ESCAPE_MAP[ch] ?? ch)
}

export function isSafeReaderUrl(rawUrl: string | null | undefined, allowDataImage = false): boolean {
  if (typeof rawUrl !== 'string') return false
  const trimmed = rawUrl.trim()
  if (!trimmed) return false
  if (trimmed.startsWith('#') || trimmed.startsWith('/')) return true
  if (allowDataImage && /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) {
    return true
  }
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

export function estimateReadingMinutes(plainText: string): number {
  const words = String(plainText ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length
  if (words === 0) return 1
  return Math.max(1, Math.round(words / 200))
}

export const READER_ALLOWED_TAGS = [
  'article',
  'section',
  'div',
  'p',
  'br',
  'hr',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'blockquote',
  'pre',
  'code',
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'mark',
  'small',
  'sub',
  'sup',
  'a',
  'img',
  'figure',
  'figcaption',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'caption'
] as const

export const READER_DROP_WITH_CONTENT_TAGS = [
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'noscript',
  'template',
  'svg',
  'math',
  'form',
  'input',
  'textarea',
  'select',
  'button'
] as const
