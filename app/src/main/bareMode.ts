import { app, BrowserWindow, session } from 'electron'
import { normalizeElectronUserAgent, withChromiumClientHints } from './userAgent'
import { createBareProfile } from './bareProfile'
import { safeRequestHost, isAuthDiagnosticHost, safeNetworkError } from './authDiagnostics'
import { configureBarePermissions } from './barePermissions'

/*
 * NITOREL_SURF_BARE=<url> opens a clean, isolated Electron window without Surf's
 * preloads, request hooks or adblocker. Never share the normal profile or its
 * cookies: two Chromium processes opening the same storage can corrupt it.
 */
export function runBareModeIfRequested(): boolean {
  const target = process.env.NITOREL_SURF_BARE
  if (!target) return false

  const profile = createBareProfile(app.getPath('temp'))
  process.once('exit', profile.cleanup)
  app.setPath('userData', profile.path)
  app.setPath('sessionData', profile.path)

  app.whenReady().then(async () => {
    const ses = session.fromPartition('nitorel-bare')
    configureBarePermissions(ses)
    ses.setUserAgent(normalizeElectronUserAgent(ses.getUserAgent(), false))
    ses.webRequest.onBeforeSendHeaders((details, callback) => {
      callback({ requestHeaders: withChromiumClientHints(details.requestHeaders, details.url) })
    })
    if (process.env.NITOREL_SURF_AUTH_LOG === '1') {
      ses.webRequest.onCompleted((d) => {
        const host = safeRequestHost(d.url)
        if (isAuthDiagnosticHost(host)) console.log(`[auth] ${host} ${d.statusCode}`)
      })
      ses.webRequest.onErrorOccurred((d) => {
        const host = safeRequestHost(d.url)
        if (isAuthDiagnosticHost(host)) {
          console.log(`[auth] ${host} ${safeNetworkError(d.error)}`)
        }
      })
    }
    const win = new BrowserWindow({
      width: 1280,
      height: 860,
      title: 'Nitorel Surf (bare — isolated)',
      webPreferences: {
        session: ses,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false
      }
    })
    const started = Date.now()
    win.webContents.on('did-finish-load', () => {
      console.log(`[bare] did-finish-load after ${Date.now() - started} ms`)
    })
    const url = new URL(target)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      throw new Error('Bare mode accepts HTTP(S) URLs only')
    }
    await win.loadURL(url.href)
  }).catch((err) => {
    console.error('[bare] navigation failed:', err?.code ?? err?.name ?? 'unknown error')
    app.exit(1)
  })
  app.on('window-all-closed', () => app.quit())
  return true
}
