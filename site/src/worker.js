// surf.nitorel.com: the static landing, bundled into the Worker as modules.
// (Workers static assets need an upload JWT that our deploy proxy cannot pass.)
import html from '../public/index.html'
import svg from '../public/img/nitorel-surf.svg'
import favicon from '../public/favicon.ico'
import split from '../public/img/split-note.webp'
import frauncesLatin from '../public/fonts/fraunces-latin-opsz-normal.woff2'
import frauncesExt from '../public/fonts/fraunces-latin-ext-opsz-normal.woff2'
import interLatin from '../public/fonts/inter-latin-wght-normal.woff2'
import interExt from '../public/fonts/inter-latin-ext-wght-normal.woff2'
import mono from '../public/fonts/jetbrains-mono-latin-wght-normal.woff2'
import outfitLatin from '../public/fonts/outfit-latin-wght-normal.woff2'
import outfitExt from '../public/fonts/outfit-latin-ext-wght-normal.woff2'
import footerCss from '../public/nitorel-footer.css'

const LONG = 'public, max-age=31536000, immutable'
const WEEK = 'public, max-age=604800'

const files = {
  '/': [html, 'text/html; charset=utf-8', 'public, max-age=300'],
  '/favicon.ico': [favicon, 'image/x-icon', 'public, max-age=3600'],
  '/img/nitorel-surf.svg': [svg, 'image/svg+xml', WEEK],
  '/img/split-note.webp': [split, 'image/webp', WEEK],
  '/fonts/fraunces-latin-opsz-normal.woff2': [frauncesLatin, 'font/woff2', LONG],
  '/fonts/fraunces-latin-ext-opsz-normal.woff2': [frauncesExt, 'font/woff2', LONG],
  '/fonts/inter-latin-wght-normal.woff2': [interLatin, 'font/woff2', LONG],
  '/fonts/inter-latin-ext-wght-normal.woff2': [interExt, 'font/woff2', LONG],
  '/fonts/jetbrains-mono-latin-wght-normal.woff2': [mono, 'font/woff2', LONG],
  '/fonts/outfit-latin-wght-normal.woff2': [outfitLatin, 'font/woff2', LONG],
  '/fonts/outfit-latin-ext-wght-normal.woff2': [outfitExt, 'font/woff2', LONG],
  '/nitorel-footer.css': [footerCss, 'text/css; charset=utf-8', 'public, max-age=3600'],
  '/robots.txt': ['User-agent: *\nAllow: /\n', 'text/plain; charset=utf-8', WEEK]
}

export default {
  fetch(request) {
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
    const { pathname } = url
    const hit = files[pathname === '/index.html' ? '/' : pathname]
    if (!hit) {
      return new Response('Bulunamadı', {
        status: 404,
        headers: { 'content-type': 'text/plain; charset=utf-8' }
      })
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } })
    }
    const [body, type, cache] = hit
    const headers = {
      'content-type': type,
      'cache-control': cache,
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin'
    }
    if (url.protocol === 'https:') {
      headers['strict-transport-security'] = 'max-age=31536000'
    }
    return new Response(request.method === 'HEAD' ? null : body, { headers })
  }
}
