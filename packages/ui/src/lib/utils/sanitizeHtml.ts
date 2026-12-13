/**
 * Strict allowlist HTML sanitizer for UI dialogs and notifications.
 * Escapes all HTML first, then restores only exact zero-attribute inline formatting tags
 * (`<i>`, `<b>`, `<em>`, `<strong>`, `<br>`), preventing XSS from untrusted titles/messages.
 */
const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}

const ALLOWED_TAGS = /&lt;(\/?(?:i|b|em|strong)|br\s*\/?)&gt;/gi

export function sanitizeBasicHtml(input: string | undefined | null): string {
  if (typeof input !== 'string' || !input) return ''
  const escaped = input.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch])
  return escaped.replace(ALLOWED_TAGS, (_, tag: string) => {
    const normalized = tag.toLowerCase().replace(/\s+/g, '')
    if (normalized === 'br' || normalized === 'br/') return '<br>'
    return `<${normalized}>`
  })
}
