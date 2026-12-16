import { isAbsolute, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export const LOCAL_HTML_SCHEME = 'nitorel-local-view'

export const LOCAL_HTML_CSP = [
  "default-src 'none'",
  'sandbox allow-scripts',
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data:',
  'media-src data: blob:',
  "connect-src 'none'",
  "object-src 'none'",
  "frame-src 'none'",
  "worker-src 'none'",
  "base-uri 'none'",
  "form-action 'none'"
].join('; ')

/** Only the selected entry and built renderer assets may be requested. */
export function isAllowedLocalDocumentRequest(
  mode: 'html' | 'viewer',
  entryUrl: string,
  assetsDirectory: string,
  rawUrl: string,
  resourceType: string,
  method: string
): boolean {
  if (method !== 'GET' && method !== 'HEAD') return false
  if (resourceType === 'mainFrame') return rawUrl === entryUrl
  if (resourceType === 'subFrame') return false

  try {
    const url = new URL(rawUrl)
    if (url.protocol === 'data:' || url.protocol === 'blob:') return true
    if (mode !== 'viewer' || url.protocol !== 'file:' || url.host || url.search || url.hash)
      return false
    const file = fileURLToPath(url)
    const subpath = relative(resolve(assetsDirectory), file)
    return (
      subpath !== '' &&
      subpath !== '..' &&
      !subpath.startsWith('..' + sep) &&
      !isAbsolute(subpath) &&
      /\.(?:m?js|css|wasm|woff2?|ttf|otf|png|jpe?g|webp|svg|gif|bcmap|pfb|bin)$/i.test(file)
    )
  } catch {
    return false
  }
}

// The previous viewer placed user HTML directly into a data URL. Never restore
// those entries into the normal browser session with its usual preload.
const legacyHtmlHeader =
  '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'
const legacyHtmlPrefix =
  'data:text/html;charset=utf-8;base64,' +
  Buffer.from(
    legacyHtmlHeader.slice(0, legacyHtmlHeader.length - (legacyHtmlHeader.length % 3))
  ).toString('base64')

export function isStoredLocalDocumentViewUrl(raw: string): boolean {
  if (raw.startsWith(legacyHtmlPrefix)) return true
  try {
    const url = new URL(raw)
    return (
      url.protocol === LOCAL_HTML_SCHEME + ':' ||
      (url.protocol === 'file:' && url.pathname.endsWith('/LocalDocument/document.html'))
    )
  } catch {
    return false
  }
}
