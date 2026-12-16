import type { WebContents } from 'electron'
import { readLocalDocument } from './localDocumentAccess'
import { decodeDocument } from './localDocumentContent'

export async function openIsolatedHtml(contents: WebContents, filePath: string) {
  const payload = await readLocalDocument(filePath)

  if (payload.kind !== 'html') {
    throw new Error('Invalid HTML document')
  }

  const preferences = (
    contents as WebContents & {
      getLastWebPreferences?: () => Electron.WebPreferences
    }
  ).getLastWebPreferences?.()

  if (
    !preferences?.sandbox ||
    preferences.nodeIntegration ||
    preferences.preload ||
    preferences.webSecurity === false
  ) {
    throw new Error('Unsafe HTML renderer configuration')
  }

  contents.setWindowOpenHandler(() => ({
    action: 'deny'
  }))

  contents.on('will-navigate', (event) => {
    event.preventDefault()
  })

  contents.on('will-redirect', (event) => {
    event.preventDefault()
  })

  contents.on('will-attach-webview', (event) => {
    event.preventDefault()
  })

  const source = decodeDocument(payload.data)

  const policy = [
    "default-src 'none'",
    "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline'",
    'img-src data: blob:',
    'font-src data:',
    'media-src data: blob:',
    "connect-src 'none'",
    "object-src 'none'",
    "frame-src 'none'",
    "base-uri 'none'",
    "form-action 'none'"
  ].join('; ')

  const html =
    '<!doctype html>' +
    '<meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="' +
    policy +
    '">' +
    source

  const url = 'data:text/html;charset=utf-8;base64,' + Buffer.from(html, 'utf8').toString('base64')

  await contents.loadURL(url)
}
