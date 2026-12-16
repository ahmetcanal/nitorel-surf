import { session, type Session, type WebContents } from 'electron'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  isAllowedLocalDocumentRequest,
  LOCAL_HTML_CSP,
  LOCAL_HTML_SCHEME
} from './localDocumentIsolationPolicy'
import { LOCAL_DOCUMENT_PARTITION_PREFIX } from './workspaceSessionBoundary'

export interface LocalDocumentIsolation {
  readonly mode: 'html' | 'viewer'
  readonly session: Session
  readonly entryUrl: string
  isActive: () => boolean
  setHtml: (source: string) => void
  dispose: () => void
}

/** Created only after consuming a main-process document capability. Never persisted/reused. */
export function createLocalDocumentIsolation(mode: 'html' | 'viewer'): LocalDocumentIsolation {
  const id = randomUUID()
  const isolated = session.fromPartition(LOCAL_DOCUMENT_PARTITION_PREFIX + id, { cache: false })
  const entryUrl =
    mode === 'html'
      ? `${LOCAL_HTML_SCHEME}://${id}/document.html`
      : pathToFileURL(resolve(__dirname, '../renderer/LocalDocument/document.html')).href
  const assetsDirectory = resolve(__dirname, '../renderer/assets')
  let closed = false
  let html: string | undefined

  isolated.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  isolated.setPermissionCheckHandler(() => false)
  isolated.setDevicePermissionHandler(() => false)
  isolated.on('will-download', (event) => event.preventDefault())
  isolated.webRequest.onBeforeRequest((details, callback) => {
    callback({
      cancel:
        closed ||
        !isAllowedLocalDocumentRequest(
          mode,
          entryUrl,
          assetsDirectory,
          details.url,
          details.resourceType,
          details.method
        )
    })
  })

  if (mode === 'html') {
    isolated.protocol.handle(LOCAL_HTML_SCHEME, (request) => {
      if (closed || request.url !== entryUrl || request.method !== 'GET' || html === undefined)
        return new Response(null, { status: 404 })
      return new Response(html, {
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': LOCAL_HTML_CSP,
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
          'X-DNS-Prefetch-Control': 'off'
        }
      })
    })
  }

  return {
    mode,
    session: isolated,
    entryUrl,
    isActive: () => !closed,
    setHtml(source) {
      if (closed || mode !== 'html') throw new Error('Document session closed or invalid')
      html = source
    },
    dispose() {
      if (closed) return
      closed = true
      html = undefined
      if (mode === 'html') isolated.protocol.unhandle(LOCAL_HTML_SCHEME)
      // Leave the deny rules installed: Electron may retain an in-memory Session.
      void isolated.clearStorageData().catch(() => {})
      void isolated.clearCache().catch(() => {})
    }
  }
}

export function guardLocalDocumentContents(
  contents: WebContents,
  isolation: LocalDocumentIsolation
): void {
  if (contents.session !== isolation.session) throw new Error('Incorrect document session')
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', (event) => event.preventDefault())
  contents.on('will-frame-navigate', (event) => event.preventDefault())
  contents.on('will-redirect', (event) => event.preventDefault())
  contents.on('will-attach-webview', (event) => event.preventDefault())
  contents.once('destroyed', isolation.dispose)
  contents.once('render-process-gone', isolation.dispose)
}
