import { describe, expect, it } from 'vitest'
import { siteFavicon } from '@deta/utils/browser'

describe('siteFavicon', () => {
  it('uses the site’s own /favicon.ico for full URLs', () => {
    expect(siteFavicon('https://example.com/a/b?q=1#x')).toBe('https://example.com/favicon.ico')
    expect(siteFavicon('http://example.com:8080/page')).toBe('http://example.com:8080/favicon.ico')
  })

  it('accepts bare hostnames', () => {
    expect(siteFavicon('en.wikipedia.org')).toBe('https://en.wikipedia.org/favicon.ico')
    expect(siteFavicon('  example.com  ')).toBe('https://example.com/favicon.ico')
  })

  it('never points at a third-party favicon service', () => {
    for (const input of ['https://example.com', 'example.com', 'youtube.com/watch?v=1']) {
      expect(siteFavicon(input)).not.toMatch(/google\.com|gstatic|duckduckgo/)
    }
  })

  it('returns an empty string for empty or non-web input', () => {
    expect(siteFavicon('')).toBe('')
    expect(siteFavicon(null)).toBe('')
    expect(siteFavicon(undefined)).toBe('')
    expect(siteFavicon('file:///home/user/doc.pdf')).toBe('')
    expect(siteFavicon('javascript:alert(1)')).toBe('')
    expect(siteFavicon('surf://resource/123')).toBe('')
  })
})
