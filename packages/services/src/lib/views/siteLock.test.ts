import { describe, expect, it } from 'vitest'
import {
  buildCollectionSiteKeys,
  isAuthOrRedirectUrl,
  isCrossSiteNavigation,
  matchesCollectionLinkTab,
  matchesCollectionSite,
  siteKeyForHostname,
  siteKeyForUrl
} from './siteLock'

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

describe('collection site helpers', () => {
  it('extracts registrable site keys for web URLs only', () => {
    expect(siteKeyForUrl('https://www.linkedin.com/feed')).toBe('linkedin.com')
    expect(siteKeyForUrl('https://topluluk.komunite.com.tr/feed')).toBe('komunite.com.tr')
    expect(siteKeyForUrl('surf://surf/notebook/drafts')).toBeNull()
    expect(siteKeyForUrl('not a url')).toBeNull()
  })

  it('matches open tabs against saved collection sites', () => {
    const keys = buildCollectionSiteKeys([
      'https://x.com/',
      'https://medium.com/',
      'https://topluluk.komunite.com.tr/'
    ])
    expect(matchesCollectionSite('https://x.com/home', keys)).toBe(true)
    expect(matchesCollectionSite('https://blog.medium.com/post', keys)).toBe(true)
    expect(matchesCollectionSite('https://komunite.com.tr/feed', keys)).toBe(true)
    expect(matchesCollectionSite('https://github.com/', keys)).toBe(false)
    expect(matchesCollectionSite('surf://surf/notebook/drafts', keys)).toBe(false)
  })

  it('matches root collection links to redirected site paths without colliding deep links', () => {
    expect(matchesCollectionLinkTab('https://x.com/home', 'https://x.com/')).toBe(true)
    expect(matchesCollectionLinkTab('https://www.linkedin.com/feed/', 'https://linkedin.com')).toBe(
      true
    )
    expect(
      matchesCollectionLinkTab('https://github.com/org/repo-a', 'https://github.com/org/repo-a/')
    ).toBe(true)
    expect(
      matchesCollectionLinkTab('https://github.com/org/repo-b', 'https://github.com/org/repo-a')
    ).toBe(false)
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

  it('protects locked web tabs from surf:// navigations and pinned surf:// tabs from leaving their page', () => {
    expect(isCrossSiteNavigation('https://chatgpt.com/', 'surf://surf/notebook/drafts')).toBe(true)
    expect(isCrossSiteNavigation('https://x.com/home', 'surf://surf/notebook/nb-1')).toBe(true)
    expect(isCrossSiteNavigation('surf://surf/notebook', 'https://x.com/')).toBe(true)
    expect(isCrossSiteNavigation('surf://surf/notebook', 'surf://surf/notebook/drafts')).toBe(true)
    expect(isCrossSiteNavigation('surf://surf/notebook/a', 'surf://surf/notebook/b')).toBe(true)
    expect(
      isCrossSiteNavigation('surf://surf/notebook/drafts', 'surf://surf/notebook/drafts/?focus=1')
    ).toBe(false)
  })

  it('ignores non-page schemes, blank initial URLs and invalid URLs', () => {
    expect(isCrossSiteNavigation('about:blank', 'https://x.com/')).toBe(false)
    expect(isCrossSiteNavigation('https://x.com/', 'mailto:a@b.c')).toBe(false)
    expect(isCrossSiteNavigation('https://x.com/', 'javascript:void(0)')).toBe(false)
    expect(isCrossSiteNavigation('', 'https://x.com/')).toBe(false)
  })

  it('never intercepts cross-site auth-bridge or OAuth redirects (Lovable preview loop regression)', () => {
    const keys = buildCollectionSiteKeys(['https://lovable.dev/', 'https://github.com/'])
    const authBridge =
      'https://lovable.dev/auth-bridge?project_id=lovp_test&return_url=https%3A%2F%2Fpreview--demo.lovable.app%2F__l5e%2Fauth%2Fbootstrap%3Freturn_to%3Dhttps%253A%252F%252Fpreview--demo.lovable.app%252Fdump%252F'
    const bootstrap =
      'https://preview--demo.lovable.app/__l5e/auth/bootstrap?return_to=https%3A%2F%2Fpreview--demo.lovable.app%2Fdump%2F'
    const finalPreview = 'https://preview--demo.lovable.app/dump/?__lovable_receipt=mat_test'

    expect(isAuthOrRedirectUrl(authBridge)).toBe(true)
    expect(isAuthOrRedirectUrl(bootstrap)).toBe(true)
    expect(isAuthOrRedirectUrl('https://lovable.dev/projects/abc')).toBe(false)

    // Auth-bridge tabs on a saved collection domain must not become site-locked
    expect(matchesCollectionSite(authBridge, keys)).toBe(false)
    expect(matchesCollectionSite('https://lovable.dev/projects/abc', keys)).toBe(true)

    // Both directions of the preview auth-bridge round-trip must stay in the same tab
    expect(isCrossSiteNavigation(bootstrap, authBridge)).toBe(false)
    expect(isCrossSiteNavigation(authBridge, bootstrap)).toBe(false)
    expect(isCrossSiteNavigation(authBridge, finalPreview)).toBe(false)

    // Standard OAuth / SSO redirects also stay in-place
    expect(
      isCrossSiteNavigation(
        'https://github.com/login/oauth/authorize?redirect_uri=https%3A%2F%2Fapp.example.com%2Fcb',
        'https://app.example.com/cb?code=123'
      )
    ).toBe(false)

    // Normal outbound links from the Lovable editor remain protected by site-lock
    expect(
      isCrossSiteNavigation(
        'https://lovable.dev/projects/abc',
        'https://preview--demo.lovable.app/dump/'
      )
    ).toBe(true)
    expect(
      isCrossSiteNavigation('https://lovable.dev/projects/abc', 'https://example.com/docs')
    ).toBe(true)
  })
})
