// nitorel.surf: static landing, legal/trust pages, and SEO/GEO/AEO discovery files
// bundled into the Cloudflare Worker as modules (redirects legacy surf.nitorel.com -> nitorel.surf).
// (Workers static assets need an upload JWT that our deploy proxy cannot pass.)
import html from '../public/index.html'
import enHtml from '../public/en.html'
import assistantHtml from '../public/assistant.html'
import assistantMascot from '../public/img/surf-chat-mascot.svg'
import assistantCss from '../public/assistant.css'
import analyticsClient from '../public/analytics-client.js'
import assistantClient from '../public/assistant-client.js'
import { handleSurfAssistant } from './assistant.mjs'
import gizlilikHtml from '../public/gizlilik.html'
import androidHtml from '../public/android.html'
import kullanimHtml from '../public/kullanim-sartlari.html'
import cerezHtml from '../public/cerez-politikasi.html'
import guvenlikHtml from '../public/guvenlik.html'
import lisansHtml from '../public/lisans.html'
import destekHtml from '../public/destek.html'
import yeniliklerHtml from '../public/yenilikler.html'
import notFoundHtml from '../public/404.html'
import svg from '../public/img/nitorel-surf.svg'
import favicon from '../public/favicon.ico'
import appleTouchIcon from '../public/apple-touch-icon.png'
import ogImage from '../public/og-image.png'
import split from '../public/img/split-note.webp'
import frauncesLatin from '../public/fonts/fraunces-latin-opsz-normal.woff2'
import frauncesExt from '../public/fonts/fraunces-latin-ext-opsz-normal.woff2'
import frauncesItalicLatin from '../public/fonts/fraunces-latin-opsz-italic.woff2'
import frauncesItalicExt from '../public/fonts/fraunces-latin-ext-opsz-italic.woff2'
import interLatin from '../public/fonts/inter-latin-wght-normal.woff2'
import interExt from '../public/fonts/inter-latin-ext-wght-normal.woff2'
import mono from '../public/fonts/jetbrains-mono-latin-wght-normal.woff2'
import outfitLatin from '../public/fonts/outfit-latin-wght-normal.woff2'
import outfitExt from '../public/fonts/outfit-latin-ext-wght-normal.woff2'
import footerCss from '../public/nitorel-footer.css'
import subpageCss from '../public/subpage.css'
import robotsTxt from '../public/robots.txt'
import sitemapXml from '../public/sitemap.xml'
import llmsTxt from '../public/llms.txt'
import llmsFullTxt from '../public/llms-full.txt'
import securityTxt from '../public/security.txt'
import indexnowKeyTxt from '../public/indexnow-key.txt'
import manifestJson from '../public/manifest.webmanifest'
import versionJson from '../public/version.json'

const LONG = 'public, max-age=31536000, immutable'
const WEEK = 'public, max-age=604800'
const HOUR = 'public, max-age=3600'
const PAGE = 'public, max-age=300'

const HTML_TYPE = 'text/html; charset=utf-8'
const TEXT_TYPE = 'text/plain; charset=utf-8'
const INDEXNOW_KEY = indexnowKeyTxt.trim()

const files = {
  '/': [html, HTML_TYPE, PAGE],
  '/en': [enHtml, HTML_TYPE, PAGE],
  '/sor': [
    assistantHtml.replace('<!-- surf-chat-mascot -->', assistantMascot),
    HTML_TYPE,
    'no-store'
  ],
  '/assistant.css': [assistantCss, 'text/css; charset=utf-8', PAGE],
  '/analytics-client.js': [analyticsClient, 'text/javascript; charset=utf-8', PAGE],
  '/assistant-client.js': [assistantClient, 'text/javascript; charset=utf-8', PAGE],
  '/android': [androidHtml, HTML_TYPE, PAGE],
  '/gizlilik': [gizlilikHtml, HTML_TYPE, PAGE],
  '/kullanim-sartlari': [kullanimHtml, HTML_TYPE, PAGE],
  '/cerez-politikasi': [cerezHtml, HTML_TYPE, PAGE],
  '/guvenlik': [guvenlikHtml, HTML_TYPE, PAGE],
  '/lisans': [lisansHtml, HTML_TYPE, PAGE],
  '/destek': [destekHtml, HTML_TYPE, PAGE],
  '/yenilikler': [yeniliklerHtml, HTML_TYPE, PAGE],
  '/favicon.ico': [favicon, 'image/x-icon', HOUR],
  '/apple-touch-icon.png': [appleTouchIcon, 'image/png', WEEK],
  '/og-image.png': [ogImage, 'image/png', WEEK],
  '/manifest.webmanifest': [manifestJson, 'application/manifest+json; charset=utf-8', HOUR],
  '/img/surf-chat-mascot.svg': [assistantMascot, 'image/svg+xml', PAGE],
  '/img/nitorel-surf.svg': [svg, 'image/svg+xml', WEEK],
  '/img/split-note.webp': [split, 'image/webp', WEEK],
  '/fonts/fraunces-latin-opsz-normal.woff2': [frauncesLatin, 'font/woff2', LONG],
  '/fonts/fraunces-latin-ext-opsz-normal.woff2': [frauncesExt, 'font/woff2', LONG],
  '/fonts/fraunces-latin-opsz-italic.woff2': [frauncesItalicLatin, 'font/woff2', LONG],
  '/fonts/fraunces-latin-ext-opsz-italic.woff2': [frauncesItalicExt, 'font/woff2', LONG],
  '/fonts/inter-latin-wght-normal.woff2': [interLatin, 'font/woff2', LONG],
  '/fonts/inter-latin-ext-wght-normal.woff2': [interExt, 'font/woff2', LONG],
  '/fonts/jetbrains-mono-latin-wght-normal.woff2': [mono, 'font/woff2', LONG],
  '/fonts/outfit-latin-wght-normal.woff2': [outfitLatin, 'font/woff2', LONG],
  '/fonts/outfit-latin-ext-wght-normal.woff2': [outfitExt, 'font/woff2', LONG],
  '/nitorel-footer.css': [footerCss, 'text/css; charset=utf-8', HOUR],
  '/subpage.css': [subpageCss, 'text/css; charset=utf-8', HOUR],
  '/robots.txt': [robotsTxt, TEXT_TYPE, HOUR],
  '/sitemap.xml': [sitemapXml, 'application/xml; charset=utf-8', HOUR],
  '/llms.txt': [llmsTxt, TEXT_TYPE, HOUR],
  '/llms-full.txt': [llmsFullTxt, TEXT_TYPE, HOUR],
  '/.well-known/security.txt': [securityTxt, TEXT_TYPE, HOUR],
  '/security.txt': [securityTxt, TEXT_TYPE, HOUR],
  '/indexnow-key.txt': [INDEXNOW_KEY, TEXT_TYPE, HOUR],
  [`/${INDEXNOW_KEY}.txt`]: [INDEXNOW_KEY, TEXT_TYPE, HOUR],
  '/version.json': [versionJson, 'application/json; charset=utf-8', 'no-cache']
}

const redirects = {
  '/index.html': '/',
  '/en.html': '/en',
  '/android.html': '/android',
  '/gizlilik.html': '/gizlilik',
  '/kullanim-sartlari.html': '/kullanim-sartlari',
  '/kullanim-kosullari': '/kullanim-sartlari',
  '/kullanim-kosullari.html': '/kullanim-sartlari',
  '/cerez-politikasi.html': '/cerez-politikasi',
  '/guvenlik.html': '/guvenlik',
  '/lisans.html': '/lisans',
  '/privacy': '/gizlilik',
  '/terms': '/kullanim-sartlari',
  '/cookies': '/cerez-politikasi',
  '/security': '/guvenlik',
  '/license': '/lisans',
  '/destek.html': '/destek',
  '/yenilikler.html': '/yenilikler',
  '/changelog': '/yenilikler',
  '/surum-notlari': '/yenilikler',
  '/sponsor': '/destek',
  '/support': '/destek',
  '/donate': '/destek'
}

// Cloudflare Web Analytics (cookieless) beacon: script host and report endpoint.
const ANALYTICS_SCRIPT = 'https://static.cloudflareinsights.com'
const ANALYTICS_CONNECT = 'https://cloudflareinsights.com'
const KREOSUS_ORIGIN = 'https://kreosus.com'

function buildCsp({ inline, analytics, ga4 = false, kreosus = false }) {
  const unsafeInline = inline ? " 'unsafe-inline'" : ''
  return [
    "default-src 'self'",
    `script-src 'self'${unsafeInline}${analytics ? ' ' + ANALYTICS_SCRIPT : ''}${ga4 ? ' https://www.googletagmanager.com' : ''}${kreosus ? ' ' + KREOSUS_ORIGIN : ''}`,
    `style-src 'self'${unsafeInline}${kreosus ? ' ' + KREOSUS_ORIGIN : ''}`,
    `img-src 'self' data:${ga4 ? ' https://www.google-analytics.com https://region1.google-analytics.com https://www.googletagmanager.com' : ''}`,
    "font-src 'self'",
    `connect-src 'self'${analytics ? ' ' + ANALYTICS_CONNECT : ''}${ga4 ? ' https://www.google-analytics.com https://region1.google-analytics.com https://analytics.google.com https://region1.analytics.google.com https://www.googletagmanager.com' : ''}`,
    ...(kreosus ? [`frame-src 'self' ${KREOSUS_ORIGIN} https:`] : []),
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    'upgrade-insecure-requests'
  ].join('; ')
}

const HTML_CSP = buildCsp({ inline: true, analytics: true })
const LANDING_CSP = buildCsp({ inline: true, analytics: true, ga4: true })
const SUPPORT_CSP = buildCsp({ inline: true, analytics: true, kreosus: true })
// The /sor assistant page stays strict: no inline code and no analytics.
const ASSISTANT_CSP = buildCsp({ inline: false, analytics: false })

const PERMISSIONS_POLICY =
  'camera=(), microphone=(), geolocation=(), interest-cohort=(), browsing-topics=()'

function baseHeaders(url, type, cache) {
  const headers = {
    'content-type': type,
    'cache-control': cache,
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'permissions-policy': PERMISSIONS_POLICY
  }
  if (type === HTML_TYPE) {
    headers['content-security-policy'] = HTML_CSP
  }
  if (url.protocol === 'https:') {
    headers['strict-transport-security'] = 'max-age=31536000'
  }
  return headers
}

function stripTrailingSlashes(pathname) {
  let end = pathname.length
  while (end > 1 && pathname.charCodeAt(end - 1) === 47) end -= 1
  return end === pathname.length ? pathname : pathname.slice(0, end)
}

export default {
  fetch(request, env) {
    const url = new URL(request.url)
    if (url.protocol === 'http:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
      url.protocol = 'https:'
      return new Response(null, {
        status: 308,
        headers: {
          location: url.toString(),
          'cache-control': 'no-store'
        }
      })
    }
    if (url.hostname === 'surf.nitorel.com' || url.hostname === 'www.nitorel.surf') {
      url.hostname = 'nitorel.surf'
      url.protocol = 'https:'
      return new Response(null, {
        status: 301,
        headers: {
          location: url.toString(),
          'cache-control': HOUR
        }
      })
    }
    if (url.pathname === '/api/surf-assistant') return handleSurfAssistant(request, env)
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } })
    }

    const { pathname } = url

    // Canonicalize trailing slashes on non-root paths (e.g. /gizlilik/ -> /gizlilik)
    if (pathname.length > 1 && pathname.endsWith('/')) {
      const clean = stripTrailingSlashes(pathname)
      const target = redirects[clean] ?? (files[clean] ? clean : null)
      if (target) {
        url.pathname = target
        return new Response(null, {
          status: 301,
          headers: {
            location: url.toString(),
            'cache-control': HOUR
          }
        })
      }
    }

    if (redirects[pathname]) {
      url.pathname = redirects[pathname]
      return new Response(null, {
        status: 301,
        headers: {
          location: url.toString(),
          'cache-control': HOUR
        }
      })
    }

    const hit = files[pathname]
    if (!hit) {
      const headers = {
        ...baseHeaders(url, HTML_TYPE, 'no-store'),
        'x-robots-tag': 'noindex, follow'
      }
      return new Response(request.method === 'HEAD' ? null : notFoundHtml, {
        status: 404,
        headers
      })
    }

    const [body, type, cache] = hit
    const headers = baseHeaders(url, type, cache)
    if (pathname === '/' || pathname === '/en') headers['content-security-policy'] = LANDING_CSP
    if (pathname === '/destek') headers['content-security-policy'] = SUPPORT_CSP
    if (pathname === '/sor') {
      headers['x-robots-tag'] = 'noindex, nofollow'
      headers['content-security-policy'] = ASSISTANT_CSP
      headers['referrer-policy'] = 'no-referrer'
    }
    if (
      pathname === '/' ||
      pathname === '/en' ||
      pathname === '/llms.txt' ||
      pathname === '/llms-full.txt'
    ) {
      headers['x-robots-tag'] = 'index, follow'
    }
    return new Response(request.method === 'HEAD' ? null : body, { headers })
  }
}
