import DOMPurify from 'dompurify'

export const generateNameFromURL = (url: string) => {
  try {
    const urlObj = new URL(url)

    // use the hostname as the name and clean it up (remove www, replace dots with spaces, capitalize and get rid of the TLD)
    return urlObj.hostname
      .split('.')
      .slice(-2)
      .join('.')
      .replace(/\./g, ' ')
      .replace(/\b\w/g, (l) => l.toUpperCase())
      .split(' ')[0]
  } catch (e) {
    return null
  }
}

export const sanitizeHTML = (html: string) => {
  return DOMPurify.sanitize(html, { USE_PROFILES: { html: true } })
}

const KEEPS_WHITESPACE = 'pre, code, textarea'

/**
 * Sanitizes page HTML and collapses its whitespace for storage. The whitespace is changed on the
 * tree DOMPurify returns, never on its HTML string: rewriting sanitized markup as text can turn it
 * back into something a browser reads as script.
 */
export const sanitizeAndMinifyHTML = (html: string): string => {
  const body = DOMPurify.sanitize(html, { USE_PROFILES: { html: true }, RETURN_DOM: true })
  const texts = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  while (texts.nextNode()) {
    const node = texts.currentNode as Text
    if (node.parentElement?.closest(KEEPS_WHITESPACE)) continue
    const collapsed = node.data.replace(/[ \t\r\n\f]+/g, ' ')
    if (collapsed !== node.data) node.data = collapsed
  }
  return body.innerHTML.trim()
}
