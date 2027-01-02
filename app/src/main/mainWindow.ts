import { setupZenMode } from './zenMode'
import { app, BrowserWindow, session, screen } from 'electron'
import { appIcon } from './appIcon'
import path, { join } from 'path'
import { is } from '@electron-toolkit/utils'
import {
  attachChromeContextMenu,
  attachContextMenu,
  attachIsolatedContextMenu,
  attachLocalDocumentContextMenu
} from './contextMenu'
import { WindowState } from './winState'
import { initAdblocker } from './adblocker'
import { initDownloadManager } from './downloadManager'
import { isDev, isMac } from '@deta/utils/system'
import { pickLang } from '@deta/utils/i18n'
import { PDFViewerParams, parseURL } from '@deta/utils/formatting'

import { IPC_EVENTS_MAIN } from '@deta/services/ipc'
import { openExternalProtocolWithConsent, setupPermissionHandlers } from './permissionHandler'
import { applySpellcheckToSession } from './privacyTools'
import { getUserConfig } from './config'
import { isBlockedGuestPopup, windowOpenLogSummary } from './guestPopupPolicy'
import { shouldOpenAuthPopupWindow } from './oauthPopupPolicy'
import { isGoogleRejectedUrl } from './nitorelOAuthPolicy'
import { isBlockedWebviewSrc } from './viewNavigationPolicy'
import { isDedicatedSessionPartition } from './workspaceSessionBoundary'
import { httpsNavigationDecision } from './httpsPolicy'
import { cleanNavigationDecision, phishingDecision } from './navigationProtection'
import { applyCSPToSession } from './csp'
import { safeRequestHost, isAuthDiagnosticHost, safeNetworkError } from './authDiagnostics'
import { withChromiumClientHints } from './userAgent'
import {
  isAppSetup,
  normalizeElectronUserAgent,
  PDFViewerEntryPoint,
  SettingsWindowEntrypoint
} from './utils'

import { getWebRequestManager } from './webRequestManager'
import { mkdir, writeFile } from 'fs/promises'
import {
  checkSurfProtocolRequest,
  surfInternalProtocolHandler,
  surfProtocolHandler,
  surfletProtocolHandler
} from './surfProtocolHandlers'
import { attachWCViewManager, WCViewManager } from './viewManager'
import { showWhenReady } from './showWhenReady'
import { useLogScope } from '@deta/utils'

const log = useLogScope('MainWindow')

let mainWindow: BrowserWindow | undefined
let viewManager: WCViewManager | undefined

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
    titleBarStyle: isMac() ? 'hiddenInset' : 'hidden',
    ...(process.platform === 'linux' ? { icon: appIcon } : {}),
    trafficLightPosition: { x: 14, y: 13 },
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

  if (isMac()) {
    // Native two-finger trackpad swipe navigation on macOS.
    mainWindow.on('swipe', (_event, direction) => {
      const activeContents = getActiveViewWebContents()
      if (!activeContents || activeContents.isDestroyed()) return
      if (direction === 'left' && activeContents.navigationHistory.canGoBack()) {
        activeContents.navigationHistory.goBack()
      } else if (direction === 'right' && activeContents.navigationHistory.canGoForward()) {
        activeContents.navigationHistory.goForward()
      }
    })
  }

  const webviewSession = session.fromPartition('persist:horizon')
  const webviewSessionUserAgent = normalizeElectronUserAgent(webviewSession.getUserAgent(), false)
  // Keep navigator.userAgent aligned with the request header across all sites.
  webviewSession.setUserAgent(webviewSessionUserAgent)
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
    const flagged = phishingDecision(details)
    if (flagged) {
      callback(flagged)
      return
    }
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
    const cleaned = cleanNavigationDecision(details)
    if (cleaned) {
      callback(cleaned)
      return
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

    let isTwitch = false
    if (url.includes('twitch.tv') || url.includes('TWITCH.TV')) {
      try {
        const hostname = new URL(url).hostname.toLowerCase()
        isTwitch = hostname === 'twitch.tv' || hostname.endsWith('.twitch.tv')
      } catch {
        callback({})
        return
      }
    }

    // Client Hints say exactly what navigator.userAgentData says across main frames,
    // verification subframes (Turnstile, reCAPTCHA, hCaptcha) and XHR/fetch (see userAgent.ts).
    const nextHeaders: Record<string, string | string[]> = withChromiumClientHints(
      requestHeaders,
      url
    )
    if (!isTwitch) {
      nextHeaders['User-Agent'] = webviewSessionUserAgent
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
          const suffix = url.pathname.replace(/^\/+/, '')
          details.webContents?.loadURL(
            suffix ? `surf://surf/notebook/${suffix}` : 'surf://surf/notebook'
          )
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

  showWhenReady(mainWindow, () => {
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
    else attachLocalDocumentContextMenu(view.wcv.webContents)
  })

  setupMainWindowWebContentsHandlers(mainWindow.webContents, viewManager)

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

export function getViewManager(): WCViewManager | undefined {
  return viewManager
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

/** The renderer's focused primary view, rather than whichever webview was raised last.
 * Only a currently attached ordinary HTTP(S) tab can supply assistant context. */
export function getSurfAssistantSourceContents(id: string): Electron.WebContents | undefined {
  const view = viewManager?.views.get(id)
  if (
    !view ||
    !view.attached ||
    view.opts.permanentlyActive ||
    view.isOverlay ||
    view.isLocalDocument ||
    view.wcv.webContents.isDestroyed()
  )
    return undefined
  const contents = view.wcv.webContents
  return /^https?:\/\//i.test(contents.getURL()) && contents.getURL() !== 'https://nitorel.surf/sor'
    ? contents
    : undefined
}

/** Only a permanently active ordinary sidebar can be a Surf assistant attachment target. */
export function getSurfAssistantSidebarContents(id: string): Electron.WebContents | undefined {
  const view = viewManager?.views.get(id)
  if (
    !view ||
    !view.opts.permanentlyActive ||
    !view.attached ||
    view.isOverlay ||
    view.isLocalDocument ||
    view.wcv.webContents.isDestroyed()
  )
    return undefined
  return view.wcv.webContents.getURL() === 'https://nitorel.surf/sor'
    ? view.wcv.webContents
    : undefined
}

export function getWebContentsViews() {
  return viewManager?.getWebContentsViews() ?? []
}

const GOOGLE_REJECTED_HINT_WORLD_ID = 1104

function attachGoogleRejectedHint(contents: Electron.WebContents) {
  const showHintIfRejected = (navUrl: string) => {
    if (!isGoogleRejectedUrl(navUrl) || contents.isDestroyed()) return
    const script = `(() => {
      const ID = 'nitorel-google-rejected-hint';
      if (document.getElementById(ID)) return;
      const host = document.createElement('div');
      host.id = ID;
      host.style.cssText = 'position:fixed;left:16px;right:16px;bottom:16px;z-index:2147483647;display:flex;justify-content:center;pointer-events:auto;';
      const shadow = host.attachShadow({ mode: 'closed' });
      const style = document.createElement('style');
      style.textContent = '.box{max-width:520px;width:100%;font-family:Inter,system-ui,sans-serif;background:#fbf6ec;color:#1b1712;border:1.5px solid #1b1712;border-radius:12px;padding:12px 14px;box-shadow:0 12px 32px rgba(0,0,0,0.22);font-size:13px;line-height:1.5;display:flex;align-items:flex-start;justify-content:space-between;gap:12px}button{flex-shrink:0;border:1px solid #1b1712;background:#f2c48d;color:#1b1712;border-radius:8px;padding:4px 10px;font:inherit;font-size:12px;font-weight:600;cursor:pointer}';
      const box = document.createElement('div');
      box.className = 'box';
      const txt = document.createElement('div');
      txt.textContent = ${JSON.stringify(
        pickLang(
          'Google, Electron tabanlı tarayıcılarda bazı hesaplar için doğrudan girişi kısıtlayabiliyor. Bu sitede e-posta/kod veya şifre ile giriş seçeneği varsa onu kullanabilirsiniz.',
          'Google may restrict direct sign-in for some accounts in Electron-based browsers. If this site offers email/code or password sign-in, you can use that instead.'
        )
      )};
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.textContent = ${JSON.stringify(pickLang('Tamam', 'OK'))};
      closeBtn.addEventListener('click', () => host.remove());
      box.append(txt, closeBtn);
      shadow.append(style, box);
      document.documentElement.appendChild(host);
    })()`
    void contents
      .executeJavaScriptInIsolatedWorld(GOOGLE_REJECTED_HINT_WORLD_ID, [{ code: script }])
      .catch(() => {})
  }
  contents.on('did-navigate', (_e, navUrl) => showHintIfRejected(navUrl))
  contents.on('did-navigate-in-page', (_e, navUrl) => showHintIfRejected(navUrl))
}

function setupMainWindowWebContentsHandlers(
  contents: Electron.WebContents,
  viewManager: WCViewManager
) {
  attachChromeContextMenu(contents)
  // Prevent direct navigation in the main window by handling the `will-navigate`
  // event and the `setWindowOpenHandler`. The main window should only host the SPA
  // Nitorel Surf frontend and not navigate away from it. Any requested navigations should
  // be handled within the frontend.
  contents.on('will-navigate', (event) => {
    const mainWindow = getMainWindow()
    if (mainWindow) {
      IPC_EVENTS_MAIN.newWindowRequest.sendToWebContents(mainWindow.webContents, {
        url: event.url,
        disposition: 'foreground-tab',
        source: 'main-will-navigate'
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
        log.log('Window open handler called:', windowOpenLogSummary(details), {
          width: constructorOptions.width,
          height: constructorOptions.height
        })

        const componentId = details.features?.match(/componentId=([^;,]+)/)?.[1]
        const preserveMainFocus = /(?:^|[;,])preserveFocus=1(?:$|[;,])/.test(details.features || '')

        // IPC_EVENTS_MAIN.newWindowRequest.sendToWebContents(mainWindow.webContents, {
        //   url: details.url,
        //   disposition: details.disposition
        //   // we are explicitly not sending the webContentsId here
        // })

        const view = viewManager.createOverlayView(
          {
            id: componentId,
            overlayId: componentId,
            preserveMainFocus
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
      if (isBlockedGuestPopup(details.url)) {
        void openExternalProtocolWithConsent(
          contents,
          details.url,
          details.referrer?.url || contents.getURL()
        )
        return { action: 'deny' }
      }

      // If there is a frame name, features, or a known OAuth popup URL, keep window.opener
      // alive in a child popup window sharing the exact same browser session.
      const shouldCreateWindow =
        (details.disposition === 'new-window' &&
          (details.frameName !== '' || details.features !== '')) ||
        shouldOpenAuthPopupWindow(details)

      if (shouldCreateWindow) {
        return {
          action: 'allow',
          createWindow: undefined,
          outlivesOpener: false,
          overrideBrowserWindowOptions: {
            autoHideMenuBar: true,
            backgroundColor: '#fbf6ec',
            webPreferences: {
              session: contents.session,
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
          webContentsId: contents.id,
          source: 'guest-window-open'
        })
      }

      return { action: 'deny' }
    })

    contents.on('did-create-window', (childWindow) => {
      bindGuestPopupWindow(childWindow)
    })
    attachGoogleRejectedHint(contents)
    attachContextMenu(contents)
  })
}

function guestWindowOpenResponse(
  contents: Electron.WebContents,
  details: Electron.HandlerDetails
): Electron.WindowOpenHandlerResponse {
  // Validate before the authentication-window exception can allow the popup.
  if (isBlockedGuestPopup(details.url)) {
    void openExternalProtocolWithConsent(
      contents,
      details.url,
      details.referrer?.url || contents.getURL()
    )
    return { action: 'deny' }
  }

  // If there is a frame name, features, or a known OAuth popup URL, keep window.opener
  // alive in a child popup window sharing the exact same browser session.
  const shouldCreateWindow =
    (details.disposition === 'new-window' &&
      (details.frameName !== '' || details.features !== '')) ||
    shouldOpenAuthPopupWindow(details)

  if (shouldCreateWindow) {
    return {
      action: 'allow',
      createWindow: undefined,
      outlivesOpener: false,
      overrideBrowserWindowOptions: {
        autoHideMenuBar: true,
        backgroundColor: '#fbf6ec',
        webPreferences: {
          session: contents.session,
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
      windowOpenLogSummary(details)
    )
    IPC_EVENTS_MAIN.newWindowRequest.sendToWebContents(mainWindow.webContents, {
      url: details.url,
      disposition: details.disposition,
      webContentsId: contents.id,
      source: 'guest-window-open'
    })
  } else {
    log.warn(
      '[main] No main window, cannot send new window request:',
      windowOpenLogSummary(details)
    )
  }

  return { action: 'deny' }
}

function bindGuestPopupWindow(childWindow: BrowserWindow) {
  const popupContents = childWindow.webContents
  const guardNavigation = (event: Electron.Event, url?: string) => {
    const target = typeof url === 'string' ? url : (event as Electron.Event & { url?: string }).url
    if (typeof target === 'string' && isBlockedGuestPopup(target)) {
      event.preventDefault()
      void openExternalProtocolWithConsent(popupContents, target, popupContents.getURL())
    }
  }
  popupContents.on('will-navigate', guardNavigation)
  popupContents.on('will-redirect', guardNavigation)
  popupContents.on('will-attach-webview', (event) => event.preventDefault())
  popupContents.setWindowOpenHandler((details) => guestWindowOpenResponse(popupContents, details))
  popupContents.on('did-create-window', (nested) => bindGuestPopupWindow(nested))
  attachGoogleRejectedHint(popupContents)
  attachIsolatedContextMenu(popupContents)
}

function setupWebContentsViewWebContentsHandlers(contents: Electron.WebContents) {
  contents.setWindowOpenHandler((details: Electron.HandlerDetails) => {
    try {
      log.log('WebContentsView Window open handler called:', windowOpenLogSummary(details))
      return guestWindowOpenResponse(contents, details)
    } catch (error) {
      log.error('Error in setWindowOpenHandler:', error)
      return { action: 'deny' }
    }
  })

  contents.on('did-create-window', (childWindow) => {
    bindGuestPopupWindow(childWindow)
  })
  attachGoogleRejectedHint(contents)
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
