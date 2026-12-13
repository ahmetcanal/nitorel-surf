import { describe, expect, it } from 'vitest'
import { isCrossSiteNavigation, siteKeyForHostname } from './siteLock'

describe('siteKeyForHostname', () => {
  it('collapses subdomains to the registrable domain', () => {
    expect(siteKeyForHostname('www.linkedin.com')).toBe('linkedin.com')
    expect(siteKeyForHostname('app.tk.xyz')).toBe('tk.xyz')
    expect(siteKeyForHostname('news.bbc.co.uk')).toBe('bbc.co.uk')
    expect(siteKeyForHostname('www.example.com.tr')).toBe('example.com.tr')
  })

  it('keeps IPs and localhost as-is', () => {
    expect(siteKeyForHostname('127.0.0.1')).toBe('127.0.0.1')
    expect(siteKeyForHostname('localhost')).toBe('localhost')
  })
})

describe('isCrossSiteNavigation', () => {
  it('allows navigation within the same site', () => {
    expect(
      isCrossSiteNavigation('https://www.linkedin.com/feed', 'https://linkedin.com/in/x')
    ).toBe(false)
    expect(isCrossSiteNavigation('https://medium.com/', 'https://blog.medium.com/post')).toBe(false)
  })

  it('flags navigation to a different site', () => {
    expect(isCrossSiteNavigation('https://x.com/home', 'https://medium.com/')).toBe(true)
    expect(isCrossSiteNavigation('https://claude.ai/', 'https://github.com/')).toBe(true)
  })

  it('ignores non-web and invalid URLs', () => {
    expect(isCrossSiteNavigation('surf://surf/notebook', 'https://x.com/')).toBe(false)
    expect(isCrossSiteNavigation('about:blank', 'https://x.com/')).toBe(false)
    expect(isCrossSiteNavigation('https://x.com/', 'mailto:a@b.c')).toBe(false)
    expect(isCrossSiteNavigation('', 'https://x.com/')).toBe(false)
  })
})
