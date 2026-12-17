import { setupZenMode } from './zenMode'
import { app, BrowserWindow, session, screen } from 'electron'
import { appIcon } from './appIcon'
import path, { join } from 'path'
import { is } from '@electron-toolkit/utils'
import { attachContextMenu } from './contextMenu'
import { WindowState } from './winState'
import { initAdblocker } from './adblocker'
import { initDownloadManager } from './downloadManager'
import { isDev, isMac } from '@deta/utils/system'
import { PDFViewerParams, parseURL } from '@deta/utils/formatting'

import { IPC_EVENTS_MAIN } from '@deta/services/ipc'
import { setupPermissionHandlers } from './permissionHandler'
import { applySpellcheckToSession } from './privacyTools'
import { getUserConfig } from './config'
import { isBlockedGuestPopup } from './guestPopupPolicy'
import { isBlockedWebviewSrc } from './viewNavigationPolicy'
import { isDedicatedSessionPartition } from './workspaceSessionBoundary'
import { httpsNavigationDecision } from './httpsPolicy'
import { applyCSPToSession } from './csp'
import { safeRequestHost, isAuthDiagnosticHost, safeNetworkError } from './authDiagnostics'
import {
  buildGoogleSignInUserAgent,
  isGoogleAccountsUrl,
  stripClientHintHeaders
} from './userAgent'
import {
  isAppSetup,
  normalizeElectronUserAgent,
  PDFViewerEntryPoint,
  SettingsWindowEntrypoint
} from './utils'

import { getWebRequestManager } from './webRequestManager'
import { registerGoogleSignInPreload } from './googleSignInPreload'
// import electronDragClick from 'electron-drag-click'
import { mkdir, writeFile } from 'fs/promises'
import {
  checkSurfProtocolRequest,
  surfInternalProtocolHandler,
  surfProtocolHandler,
  surfletProtocolHandler
} from './surfProtocolHandlers'
import { attachWCViewManager, WCViewManager } from './viewManager'
import { useLogScope } from '@deta/utils'

const log = useLogScope('MainWindow')

let mainWindow: BrowserWindow | undefined
let viewManager: WCViewManager | undefined

// electronDragClick()

export function createWindow() {
  if (!isAppSetup) {
    log.warn('App is not setup, not allowed to create main window')
    return
  }

  const winState = new WindowState(
    {
      saveImmediately: is.dev
    },
    {
      isMaximized: true
    }
  )

  const currentDisplay =
    winState.state.x && winState.state.y
      ? screen.getDisplayMatching({
          x: winState.state.x,
          y: winState.state.y,
          width: winState.state.width,
          height: winState.state.height
        })
      : screen.getPrimaryDisplay()
  const screenBounds = currentDisplay.bounds

  const clamp = (value: number, min: number, max: number) => {
    return Math.min(Math.max(value, min), max)
  }

  const windowBounds = {
    x: winState.state.x ?? 0,
    y: winState.state.y ?? 0,
    width: winState.state.width ?? screenBounds.width,
    height: winState.state.height ?? screenBounds.height
  }

  const boundWindow = {
    x: clamp(
      windowBounds.x,
      screenBounds.x,
      screenBounds.x + screenBounds.width - windowBounds.width
    ),
    y: clamp(
      windowBounds.y,
      screenBounds.y,
      screenBounds.y + screenBounds.height - windowBounds.height
    ),
    width: Math.min(windowBounds.width, screenBounds.width),
    height: Math.min(windowBounds.height, screenBounds.height)
  }

  const mainWindowSession = session.fromPartition('persist:surf-app-session')
  mainWindow = new BrowserWindow({
    width: boundWindow.width,
    height: boundWindow.height,
    minWidth: 542,
    minHeight: 330,
    x: boundWindow.x,
    y: boundWindow.y,
    fullscreen: winState.state.isFullScreen,
    fullscreenable: true,
    show: false,
    autoHideMenuBar: true,
    frame: isMac() ? false : true,
    titleBarStyle: 'hidden',
    ...(process.platform === 'linux' ? { icon: appIcon } : {}),
    trafficLightPosition: { x: 15, y: 13.5 },
    webPreferences: {
      preload: join(__dirname, '../preload/core.js'),
      additionalArguments: [
        `--userDataPath=${app.getPath('userData')}`,
        `--appPath=${app.getAppPath()}${isDev ? '' : '.unpacked'}`,
        `--pdf-viewer-entry-point=${PDFViewerEntryPoint}`,
        `--settings-window-entry-point=${SettingsWindowEntrypoint}`,
        ...(process.env.ENABLE_DEBUG_PROXY ? ['--enable-debug-proxy'] : []),
        ...(process.env.DISABLE_TAB_SWITCHING_SHORTCUTS
          ? ['--disable-tab-switching-shortcuts']
          : [])
      ],
      webviewTag: true,
      sandbox: false,
      nodeIntegration: false,
      contextIsolation: true,
      session: mainWindowSession,
      defaultFontSize: 14,
      spellcheck: getUserConfig().settings?.spellcheck_enabled !== false,
      enableBlinkFeatures: 'CSSLayoutAPI'
    }
  })

  setupZenMode(mainWindow)

  const webviewSession = session.fromPartition('persist:horizon')
  const webviewSessionUserAgent = normalizeElectronUserAgent(webviewSession.getUserAgent(), false)
  const webviewSessionUserAgentGoogle = buildGoogleSignInUserAgent()
  // Pages read navigator.userAgent too: keep it identical to the request header across sites,
  // while accounts.google.com switches cleanly to Firefox UA without Chromium Client Hints.
  webviewSession.setUserAgent(webviewSessionUserAgent)
  registerGoogleSignInPreload(webviewSession)
  const webRequestManager = getWebRequestManager()

  const requestHeaderMap = (() => {
    const MAP_MAX_SIZE = 50
    const map: Map<number, { url: string; headers: Record<string, string> }> = new Map()

    return {
      map,
      set: (id: number, url: string, headers: Record<string, string>) => {
        if (map.size >= MAP_MAX_SIZE) {
          map.delete(map.keys().next().value as number)
        }
        map.set(id, { url, headers })
      },
      pop: (id: number) => {
        const headers = map.get(id)
        map.delete(id)
        return headers
      }
    }
  })()

  const perfLog = process.env.NITOREL_SURF_PERF_LOG === '1'
  const authLog = process.env.NITOREL_SURF_AUTH_LOG === '1'
  if (perfLog || authLog) {
    // Opt-in diagnostics only. Never retain or print URLs, tokens, or headers.
    const startedAt = new Map<number, { at: number; host: string }>()
    if (perfLog) {
      webRequestManager.addBeforeRequest(webviewSession, (details, callback) => {
        if (startedAt.size >= 4096) startedAt.delete(startedAt.keys().next().value!)
        startedAt.set(details.id, { at: Date.now(), host: safeRequestHost(details.url) })
        callback({})
      })
    }
    const report = (id: number, url: string, outcome: string, status?: number) => {
      const host = safeRequestHost(url)
      const started = startedAt.get(id)
      startedAt.delete(id)
      if (authLog && isAuthDiagnosticHost(host)) {
        console.log(`[auth] ${host} ${status ?? outcome}`)
      }
      if (perfLog && started !== undefined) {
        const took = Date.now() - started.at
        if (took > 1500 || outcome !== 'ok' || (status !== undefined && status >= 400)) {
          console.log(`[perf] request ${took} ms ${status ?? outcome}: ${host}`)
        }
      }
    }
    webviewSession.webRequest.onCompleted((d) => report(d.id, d.url, 'ok', d.statusCode))
    webviewSession.webRequest.onErrorOccurred((d) => report(d.id, d.url, safeNetworkError(d.error)))
    if (perfLog) {
      setInterval(() => {
        const now = Date.now()
        for (const [id, started] of startedAt) {
          if (now - started.at > 10000) {
            console.log(
              `[perf] request still pending after ${now - started.at} ms: ${started.host}`
            )
            startedAt.delete(id)
          }
        }
      }, 5000).unref?.()
    }
  }

  webRequestManager.addBeforeRequest(webviewSession, (details, callback) => {
    const httpsOnlyEnabled =
      process.env.NITOREL_SURF_HTTPS_ONLY === '1' ||
      Boolean(getUserConfig().settings?.https_only_mode)
    if (httpsOnlyEnabled && details.resourceType === 'mainFrame') {
      const decision = httpsNavigationDecision(details.url, details.method)
      if (decision.cancel || decision.redirectURL) {
        callback(decision)
        return
      }
    }
    // Fast path: regular web traffic never needs the internal-protocol checks below.
    if (details.url.startsWith('http')) {
      callback({})
      return
    }

    const isSurfProtocol = details.url.startsWith('surf:')
    const isSurfletProtocol = details.url.startsWith('surflet:')
    const isInternalPageRequest = details.url.startsWith('surf-internal:')

    const isMainFrameRequest = details.resourceType === 'mainFrame'
    const urlString = details.webContents && details.webContents.getURL()
    const url = urlString ? parseURL(urlString) : null

    // const isPDFViewerRequest = url && isInternalViewerURL(url, PDFViewerEntryPoint)
    // const isNotebookViewerRequest = url && isInternalViewerURL(url, NotebookViewerEntryPoint)
    // const isResourceViewerRequest = url && isInternalViewerURL(url, ResourceViewerEntryPoint)

    const shouldBlockSurfRequest =
      isSurfProtocol && !(checkSurfProtocolRequest(details.url) || isMainFrameRequest)

    const shouldBlockSurfletRequest =
      isSurfletProtocol && (!isMainFrameRequest || !details.webContents)

    const shouldBlockInternalRequest =
      isInternalPageRequest && (!isMainFrameRequest || !details.webContents)

    const shouldBlock =
      shouldBlockSurfRequest || shouldBlockSurfletRequest || shouldBlockInternalRequest

    if (shouldBlock) {
      // log.warn('Blocking request:', details.url, url, {
      //   shouldBlockSurfRequest,
      //   shouldBlockSurfletRequest,
      //   shouldBlockInternalRequest
      // })

      log.warn('Blocked request:', details.url, url, details.frame, details.webContents?.id)
    }

    callback({ cancel: shouldBlock })
  })

  webRequestManager.addBeforeSendHeaders(webviewSession, (details, callback) => {
    const { requestHeaders, url, id, resourceType } = details
    const isMainFrame = resourceType === 'mainFrame'
    const isGoogleAccounts = isGoogleAccountsUrl(url)

    // The session user agent already covers everything else; touching headers on
    // every subresource only costs main-process time on heavy pages.
    if (!isMainFrame && !isGoogleAccounts) {
      callback({})
      return
    }

    const hostname = new URL(url).hostname
    const isTwitch = hostname === 'twitch.tv' || hostname.endsWith('.twitch.tv')

    let nextHeaders: Record<string, string | string[]> = requestHeaders
    if (isGoogleAccounts) {
      nextHeaders = stripClientHintHeaders(requestHeaders)
      nextHeaders['User-Agent'] = webviewSessionUserAgentGoogle
    } else if (!isTwitch) {
      nextHeaders = { ...requestHeaders, 'User-Agent': webviewSessionUserAgent }
    }

    // Only main frames are read back (PDF handling). Recording every subresource
    // evicted them from the 50-entry map on busy pages.
    if (isMainFrame) {
      const normalizedRecord = Object.fromEntries(
        Object.entries(nextHeaders).map(([k, v]) => [k, Array.isArray(v) ? v.join(' ') : v])
      )
      requestHeaderMap.set(id, url, normalizedRecord)
    }
    callback({ requestHeaders: nextHeaders })
  })

  webRequestManager.addHeadersReceived(webviewSession, (details, callback) => {
    if (details.resourceType !== 'mainFrame') {
      callback({ cancel: false })
      return
    }

    const getHeaderValue = (headerName: string): string[] | undefined => {
      if (!details.responseHeaders) return
      const key = Object.keys(details.responseHeaders || {}).find(
        (k) => k.toLowerCase() === headerName.toLowerCase()
      )
      return key ? details.responseHeaders[key] : undefined
    }

    const getFilename = (header: string | undefined): string | undefined => {
      if (!header) return
      const filenameMatch = header.match(/filename\*?=['"]?(?:UTF-\d['"])?([^"';]+)['"]?/i)
      return filenameMatch ? decodeURIComponent(filenameMatch[1]) : undefined
    }

    const loadPDFViewer = (params: Partial<PDFViewerParams>) => {
      const searchParams = new URLSearchParams()
      searchParams.set('path', params.path!)
      if (params.pathOverride) searchParams.set('pathOverride', params.pathOverride)
      if (params.loading) searchParams.set('loading', 'true')
      if (params.error) searchParams.set('error', params.error)
      if (params.page) searchParams.set('page', params.page.toString())
      if (params.filename) searchParams.set('filename', params.filename)

      if (!details.webContentsId) {
        log.error('No webContentsId for PDF viewer load request')
        return
      }

      const url = `${PDFViewerEntryPoint}?${searchParams}`
      const view = viewManager?.getViewByWebContentsId(details.webContentsId)
      if (view) {
        view.loadURL(url)
      } else {
        details.webContents?.loadURL(url)
      }
    }

    const contentTypeHeader = getHeaderValue('content-type')
    const dispositionHeader = getHeaderValue('content-disposition')
    const isPDF = contentTypeHeader?.[0]?.includes('application/pdf') ?? false
    const isAttachment = dispositionHeader?.[0]?.toLowerCase().includes('attachment') ?? false
    const filename = getFilename(dispositionHeader?.[0])

    const requestData = requestHeaderMap.pop(details.id)
    const url = parseURL(requestData?.url ?? details.url)

    if (!url) {
      callback({ cancel: false })
      return
    }

    if (url.protocol === 'surf:') {
      if (isPDF) {
        callback({ cancel: true })
        loadPDFViewer({ path: details.url, filename })
      } else {
        if (url.hostname === 'resource') {
          callback({ cancel: true })
          details.webContents?.loadURL(`surf://surf/resource/${url.pathname.slice(1)}`)
        } else if (url.hostname === 'notebook') {
          callback({ cancel: true })
          details.webContents?.loadURL(`surf://surf/notebook/${url.pathname.slice(1)}`)
        } else {
          callback({ cancel: false })
        }
      }

      return
    }

    if (isPDF && !isAttachment) {
      const targetUrl = requestData?.url ?? details.url
      const parsedTarget = parseURL(targetUrl)
      if (
        !parsedTarget ||
        (parsedTarget.protocol !== 'http:' && parsedTarget.protocol !== 'https:')
      ) {
        callback({ cancel: false })
        return
      }

      callback({ cancel: true })

      const pdfTempDir = join(
        app.getPath('temp'),
        import.meta.env.M_VITE_PRODUCT_NAME || 'Nitorel Surf'
      )
      const tmpFile = join(pdfTempDir, `${crypto.randomUUID()}.pdf`)
      const MAX_PDF_BYTES = 100 * 1024 * 1024

      loadPDFViewer({ path: details.url, loading: true, filename })

      fetch(parsedTarget.href, {
        headers: requestData?.headers,
        credentials: 'include',
        signal: AbortSignal.timeout(30_000)
      })
        .then(async (resp) => {
          const contentLength = Number(resp.headers.get('content-length') || 0)
          if (contentLength > MAX_PDF_BYTES) {
            throw new Error('PDF exceeds maximum preview size')
          }
          const buffer = await resp.arrayBuffer()
          if (buffer.byteLength > MAX_PDF_BYTES) {
            throw new Error('PDF exceeds maximum preview size')
          }
          await mkdir(pdfTempDir, { recursive: true, mode: 0o700 })
          await writeFile(tmpFile, Buffer.from(buffer), { mode: 0o600 })
          loadPDFViewer({
            path: details.url,
            pathOverride: `file://${tmpFile}`,
            filename
          })
        })
        .catch((err) => {
          loadPDFViewer({
            path: details.url,
            error: String(err),
            filename
          })
        })
      return
    }

    callback({ cancel: false })
  })

  try {
    webviewSession.protocol.handle('surf', surfProtocolHandler)
    webviewSession.protocol.handle('surflet', surfletProtocolHandler)
    mainWindowSession.protocol.handle('surf', surfProtocolHandler)
    mainWindowSession.protocol.handle('surf-internal', surfInternalProtocolHandler)
  } catch (e) {
    log.error('possibly failed to register surf protocol: ', e)
  }

  applyCSPToSession(mainWindowSession)

  //
  // TODO: expose these to the renderer over IPC so
  // that the user can alter the current cached state
  //@ts-ignore
  const { clearSessionPermissions, clearAllPermissions, removePermission } =
    setupPermissionHandlers(webviewSession)
  applySpellcheckToSession(webviewSession)
  applySpellcheckToSession(mainWindowSession)

  // TODO: proper session management?
  initAdblocker('persist:horizon')
  initDownloadManager('persist:horizon')

  winState.manage(mainWindow)

  // Hack to make sure the window gets properly focused
  mainWindow.on('show', () => {
    setTimeout(() => {
      mainWindow?.focus()
    }, 200)
  })

  if (process.env.NITOREL_SURF_PERF_LOG === '1') {
    // performance.now() counts from process start in the main process.
    const since = () => Math.round(performance.now())
    mainWindow.once('ready-to-show', () =>
      console.log(`[perf] startup ready-to-show +${since()} ms`)
    )
    mainWindow.webContents.once('did-finish-load', () =>
      console.log(`[perf] startup ui-loaded +${since()} ms`)
    )
  }

  mainWindow.on('ready-to-show', () => {
    mainWindow?.webContents.setZoomLevel(0)
    mainWindow?.webContents.setZoomFactor(1.0)
    mainWindow?.webContents.setVisualZoomLevelLimits(1, 1)

    if (winState.state.isMaximized) {
      mainWindow?.maximize()
    } else if (!is.dev && process.platform !== 'linux') {
      mainWindow?.showInactive()
    } else {
      // Wayland does not support showInactive(), so use show() on Linux.
      mainWindow?.show()
    }
  })

  // mainWindow.on('enter-full-screen', () => {
  //   getMainWindow()?.webContents.send('fullscreen-change', { isFullscreen: true })
  // })

  // mainWindow.on('leave-full-screen', () => {
  //   getMainWindow()?.webContents.send('fullscreen-change', { isFullscreen: false })
  // })

  viewManager = attachWCViewManager(mainWindow)
  viewManager.on('create', (view) => {
    if (!view.isLocalDocument) setupWebContentsViewWebContentsHandlers(view.wcv.webContents)
  })

  setupMainWindowWebContentsHandlers(
    mainWindow.webContents,
    viewManager,
    webviewSessionUserAgent,
    webviewSessionUserAgentGoogle
  )

  // if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
  //   mainWindow.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/Core/core.html`)
  // } else {
  //   mainWindow.loadFile(join(__dirname, '../renderer/Core/core.html'))
  // }

  const createdWindow = mainWindow
  createdWindow.once('closed', () => {
    if (mainWindow === createdWindow) {
      mainWindow = undefined
    }
  })

  mainWindow.loadURL('surf-internal://Core/Core/core.html')
  return createdWindow
}

export function getMainWindow(): BrowserWindow | undefined {
  return mainWindow
}

/** WebContents of the tab the user is looking at, if it is a web page view. */
export function getActiveViewWebContents(): Electron.WebContents | undefined {
  const id = viewManager?.activeViewId
  if (!id) return undefined
  const view = viewManager?.views.get(id)
  if (!view || view.wcv.webContents.isDestroyed()) return undefined
  return view.wcv.webContents
}

/**
 * Re-attaches the active tab view if an overlay (e.g. the screenshot dialog) had
 * hidden it. A detached view never produces frames, so capturing it would hang.
 */
export function ensureActiveViewShown(): void {
  try {
    viewManager?.showActiveView()
  } catch {
    // no active view
  }
}

export function getWebContentsViews() {
  return viewManager?.getWebContentsViews() ?? []
}

function attachGoogleSignInUserAgent(
  contents: Electron.WebContents,
  defaultUA: string,
  googleUA: string
) {
  const applyForUrl = (targetUrl: string) => {
    if (contents.isDestroyed()) return
    const wanted = isGoogleAccountsUrl(targetUrl) ? googleUA : defaultUA
    if (contents.getUserAgent() !== wanted) {
      contents.setUserAgent(wanted)
    }
  }
  contents.on('will-navigate', (_e, target) => applyForUrl(target))
  contents.on('will-redirect', (_e, target) => applyForUrl(target))
  contents.on('did-start-navigation', (_e, target, _inPlace, isMainFrame) => {
    if (isMainFrame) applyForUrl(target)
  })
  contents.on('did-create-window', (childWindow) => {
    attachGoogleSignInUserAgent(childWindow.webContents, defaultUA, googleUA)
  })
}

function setupMainWindowWebContentsHandlers(
  contents: Electron.WebContents,
  viewManager: WCViewManager,
  defaultUA: string,
  googleUA: string
) {
  // Prevent direct navigation in the main window by handling the `will-navigate`
  // event and the `setWindowOpenHandler`. The main window should only host the SPA
  // Nitorel Surf frontend and not navigate away from it. Any requested navigations should
  // be handled within the frontend.
  contents.on('will-navigate', (event) => {
    const mainWindow = getMainWindow()
    if (mainWindow) {
      IPC_EVENTS_MAIN.newWindowRequest.sendToWebContents(mainWindow.webContents, {
        url: event.url,
        disposition: 'foreground-tab'
        // we are explicitly not sending the webContentsId here
      })
    }

    event.preventDefault()
  })

  contents.setWindowOpenHandler((details: Electron.HandlerDetails) => {
    const mainWindow = getMainWindow()

    if (!mainWindow) {
      return { action: 'deny' }
    }

    return {
      action: 'allow',
      outlivesOpener: true,
      createWindow: ({ webPreferences, ...constructorOptions }) => {
        log.log('Window open handler called with details:', details, constructorOptions)

        const componentId = details.features?.match(/componentId=([^;]+)/)?.[1]

        // IPC_EVENTS_MAIN.newWindowRequest.sendToWebContents(mainWindow.webContents, {
        //   url: details.url,
        //   disposition: details.disposition
        //   // we are explicitly not sending the webContentsId here
        // })

        const view = viewManager.createOverlayView(
          {
            id: componentId,
            overlayId: componentId
          },
          { ...constructorOptions, webPreferences }
        )

        return view.wcv.webContents
      }
    }
  })

  contents.on('will-attach-webview', (event, webPreferences, params) => {
    if (
      isDedicatedSessionPartition(params?.partition) ||
      isDedicatedSessionPartition(webPreferences.partition)
    ) {
      event.preventDefault()
      return
    }
    if (isBlockedWebviewSrc(params?.src)) {
      log.warn('Blocked webview attachment with disallowed src:', params?.src)
      event.preventDefault()
      return
    }
    delete (webPreferences as Record<string, unknown>).preloadURL
    webPreferences.webSecurity = true
    webPreferences.sandbox = true
    webPreferences.nodeIntegration = false
    webPreferences.contextIsolation = true
    webPreferences.preload = path.resolve(__dirname, '../preload/webcontents.js')
    webPreferences.spellcheck = getUserConfig().settings?.spellcheck_enabled !== false
    webPreferences.additionalArguments = [`--pdf-viewer-entry-point=${PDFViewerEntryPoint}`]
  })

  // Handle navigation requests within webviews:
  // 1. Set up a window open handler for each webview when it's attached.
  // 2. Send navigation requests to the main window renderer (Nitorel Surf preload) for handling.
  // 3. Allow opening new windows but deny other requests, and handle them within the renderer.
  contents.on('did-attach-webview', (_, contents) => {
    contents.setWindowOpenHandler((details: Electron.HandlerDetails) => {
      // Validate before the authentication-window exception can allow the popup.
      if (isBlockedGuestPopup(details.url)) return { action: 'deny' }

      // If there is a frame name or features provided we assume the request
      // is part of a auth flow and we create a new isolated window for it
      const shouldCreateWindow =
        details.disposition === 'new-window' &&
        (details.frameName !== '' || details.features !== '')

      if (shouldCreateWindow) {
        // IMPORTANT NOTE: DO NOT expose any sort of Node.js capabilities to the newly
        // created window here. The creation of it is controlled from the renderer. Because
        // of this, Nitorel Surf won't play well with websites that for some reason utilizes more
        // than one window. In the future, Each new window we create should receive its own
        // instance of Nitorel Surf.
        return {
          action: 'allow',
          createWindow: undefined,
          outlivesOpener: false,
          overrideBrowserWindowOptions: {
            webPreferences: {
              contextIsolation: true,
              nodeIntegration: false,
              sandbox: true,
              webSecurity: true
            }
          }
        }
      }

      const mainWindow = getMainWindow()
      if (mainWindow) {
        IPC_EVENTS_MAIN.newWindowRequest.sendToWebContents(mainWindow.webContents, {
          url: details.url,
          disposition: details.disposition,
          webContentsId: contents.id
        })
      }

      return { action: 'deny' }
    })

    attachGoogleSignInUserAgent(contents, defaultUA, googleUA)
    attachContextMenu(contents)
  })
}

function setupWebContentsViewWebContentsHandlers(contents: Electron.WebContents) {
  const defaultUA = normalizeElectronUserAgent(contents.session.getUserAgent(), false)
  const googleUA = buildGoogleSignInUserAgent()
  attachGoogleSignInUserAgent(contents, defaultUA, googleUA)
  contents.setWindowOpenHandler((details: Electron.HandlerDetails) => {
    try {
      log.log('WebContentsView Window open handler called with details:', details)
      // Validate before the authentication-window exception can allow the popup.
      if (isBlockedGuestPopup(details.url)) return { action: 'deny' }

      // If there is a frame name or features provided we assume the request
      // is part of a auth flow and we create a new isolated window for it
      const shouldCreateWindow =
        details.disposition === 'new-window' &&
        (details.frameName !== '' || details.features !== '')

      if (shouldCreateWindow) {
        // IMPORTANT NOTE: DO NOT expose any sort of Node.js capabilities to the newly
        // created window here. The creation of it is controlled from the renderer. Because
        // of this, Nitorel Surf won't play well with websites that for some reason utilizes more
        // than one window. In the future, Each new window we create should receive its own
        // instance of Nitorel Surf.
        return {
          action: 'allow',
          createWindow: undefined,
          outlivesOpener: false,
          overrideBrowserWindowOptions: {
            webPreferences: {
              contextIsolation: true,
              nodeIntegration: false,
              sandbox: true,
              webSecurity: true
            }
          }
        }
      }

      const mainWindow = getMainWindow()
      if (mainWindow) {
        log.log(
          '[main] Sending new window request to main window:',
          contents.id,
          details.url,
          details.disposition
        )
        IPC_EVENTS_MAIN.newWindowRequest.sendToWebContents(mainWindow.webContents, {
          url: details.url,
          disposition: details.disposition,
          webContentsId: contents.id
        })
      } else {
        log.warn('[main] No main window, cannot send new window request:', details)
      }

      return { action: 'deny' }
    } catch (error) {
      log.error('Error in setWindowOpenHandler:', error)
      return { action: 'deny' }
    }
  })

  attachContextMenu(contents)

  contents.on('will-attach-webview', (event, webPreferences, params) => {
    if (
      isDedicatedSessionPartition(params?.partition) ||
      isDedicatedSessionPartition(webPreferences.partition)
    ) {
      event.preventDefault()
      return
    }
    if (isBlockedWebviewSrc(params?.src)) {
      log.warn('Blocked webview attachment with disallowed src:', params?.src)
      event.preventDefault()
      return
    }
    delete (webPreferences as Record<string, unknown>).preloadURL
    webPreferences.webSecurity = true
    webPreferences.sandbox = true
    webPreferences.nodeIntegration = false
    webPreferences.contextIsolation = true
    webPreferences.preload = path.resolve(__dirname, '../preload/webcontents.js')
    webPreferences.spellcheck = getUserConfig().settings?.spellcheck_enabled !== false
    webPreferences.additionalArguments = [`--pdf-viewer-entry-point=${PDFViewerEntryPoint}`]
  })
}
