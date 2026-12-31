import { extractLocalDocumentPaths } from './localDocumentLaunch'
import { registerDocument } from './localDocumentRegistry'
import { LOCAL_HTML_SCHEME } from './localDocumentIsolationPolicy'
import * as electronModule from 'electron'
import { app, BrowserWindow, protocol } from 'electron'
import { prepareWidevineCdm, type EcsComponentsApi } from './widevineCdm'
import { runBareModeIfRequested } from './bareMode'
import { UNSAFE_SECURITY_SWITCHES } from './httpsPolicy'
import { extractLaunchUrl, isSafeExternalOpenUrl } from './viewNavigationPolicy'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import { readdir, unlink, stat } from 'fs/promises'
import { join, dirname } from 'path'
import { existsSync, mkdirSync, renameSync } from 'fs'
import { isDev, isMac, isWindows } from '@deta/utils/system'
import { IPC_EVENTS_MAIN } from '@deta/services/ipc'

import { createWindow, getMainWindow } from './mainWindow'
import { setAppMenu } from './appMenu'
import { registerShortcuts, unregisterShortcuts } from './shortcuts'
import { setupAdblocker } from './adblocker'
import { hydrateBrowserExtensions } from './browserExtensions'
import { setupPhishingProtection } from './phishingProtection'
import { installNavigationWatchers } from './navigationProtection'
import { ipcSenders, setupIpc } from './ipcHandlers'
import { getUserConfig, updateUserConfig } from './config'
import { isAppSetup, isDefaultBrowser, markAppAsSetup, normalizeElectronUserAgent } from './utils'
import { SurfBackendServerManager } from './surfBackend'
import { PROXY_ENV_KEYS, shouldBypassSystemProxy } from './proxyPolicy'
import { CrashHandler } from './crashHandler'
import { useLogScope } from '@deta/utils'
import { initializeSFFSMain } from './sffs'
import { startNitorelCaptureQueueFlusher, stopNitorelCaptureQueueFlusher } from './nitorelBridge'

const log = useLogScope('Main')

// NITOREL_SURF_PERF_LOG=1 prints startup milestones, counted from process start.
const perfLog = process.env.NITOREL_SURF_PERF_LOG === '1'
const perfMark = (label: string) => {
  if (perfLog) console.log(`[perf] startup ${label} +${Math.round(performance.now())} ms`)
}

const CONFIG = {
  appName: import.meta.env.M_VITE_PRODUCT_NAME || 'Nitorel Surf',
  appVersion: import.meta.env.M_VITE_APP_VERSION,
  useTmpDataDir: import.meta.env.M_VITE_USE_TMP_DATA_DIR === 'true',
  disableAutoUpdate: import.meta.env.M_VITE_DISABLE_AUTO_UPDATE === 'true',
  embeddingModelMode: import.meta.env.M_VITE_EMBEDDING_MODEL_MODE || 'default',
  forceSetupWindow: import.meta.env.M_VITE_CREATE_SETUP_WINDOW === 'true',
  sentryDSN: import.meta.env.M_VITE_SENTRY_DSN,
  appUpdatesProxyUrl: import.meta.env.M_VITE_APP_UPDATES_PROXY_URL,
  appUpdatesChannel: import.meta.env.M_VITE_APP_UPDATES_CHANNEL,
  announcementsUrl: import.meta.env.M_VITE_ANNOUNCEMENTS_URL
}

let isAppLaunched = false
let appOpenedWithURL: string | null = null
let pendingLocalDocuments: string[] = []
let localDocumentRendererReady = false
let surfBackendManager: SurfBackendServerManager | null = null
let tempCleanupInterval: ReturnType<typeof setInterval> | null = null
let quitCleanupDone = false
let quitCleanupInFlight = false

const sendSurfBackendHealth = (isHealthy: boolean) => {
  const window = getMainWindow()
  if (!window || window.isDestroyed() || window.webContents.isDestroyed()) return
  IPC_EVENTS_MAIN.setSurfBackendHealth.sendToWebContents(window.webContents, isHealthy)
}

/*
 * Hidden helper windows (e.g. the Nitorel bridge) count as open windows, so once the user
 * closed every visible one, `window-all-closed` never fired and the process lived on with
 * no UI. On Linux the next launch then handed off to that invisible instance through the
 * single-instance lock and nothing appeared until a reboot. When no visible window is
 * left (and the main window is gone), destroy the hidden ones so the app quits normally.
 */
const destroyOrphanedHiddenWindows = () => {
  if (isMac() || quitCleanupInFlight) return
  const main = getMainWindow()
  if (main && !main.isDestroyed()) return
  const remaining = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed())
  if (remaining.some((w) => w.isVisible())) return
  for (const w of remaining) w.destroy()
}

/*
 * On macOS the app stays running after its last window is closed, and hidden helper windows stay
 * with it. They must not stop the main window from coming back (Dock icon, opened link or file).
 */
const canReopenMainWindow = () => isMac() || BrowserWindow.getAllWindows().length === 0

const openMainWindow = () => {
  localDocumentRendererReady = false
  const window = createWindow()
  if (!window || window.isDestroyed()) return window

  window.webContents.on('did-start-loading', () => {
    if (getMainWindow() === window) localDocumentRendererReady = false
  })
  window.once('closed', () => {
    if (!getMainWindow() || getMainWindow() === window) {
      localDocumentRendererReady = false
    }
  })

  return window
}

async function cleanupTempFiles() {
  const dir = join(app.getPath('temp'), CONFIG.appName)
  let files: string[]
  try {
    files = await readdir(dir)
  } catch (error) {
    // No temp directory yet is the normal state, not a failure.
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    log.error('temp cleanup: cannot read', dir, error)
    return
  }
  const now = Date.now()
  const results = await Promise.allSettled(
    files.map(async (file) => {
      const filePath = join(dir, file)
      const stats = await stat(filePath)
      if (now - stats.mtimeMs > 24 * 60 * 60 * 1000) await unlink(filePath)
    })
  )
  results.forEach((result, i) => {
    if (result.status === 'rejected' && result.reason?.code !== 'ENOENT') {
      log.error('temp cleanup: cannot remove', join(dir, files[i]), result.reason)
    }
  })
}

const initializePaths = () => {
  const userDataPath = CONFIG.useTmpDataDir
    ? join(app.getPath('temp'), CONFIG.appVersion || '', CONFIG.appName)
    : join(dirname(app.getPath('userData')), CONFIG.appName)
  // Data from builds made before the rename lived in a sibling "Surf" folder: move it once.
  const legacyPath = join(dirname(userDataPath), 'Surf')
  if (!CONFIG.useTmpDataDir && !existsSync(userDataPath) && existsSync(legacyPath)) {
    try {
      renameSync(legacyPath, userDataPath)
    } catch (err) {
      console.error('Could not move legacy Surf data folder', err)
    }
  }
  mkdirSync(userDataPath, { recursive: true })
  app.setPath('userData', userDataPath)
  return userDataPath
}

const registerProtocols = () => {
  app.setAsDefaultProtocolClient('surf')
  protocol.registerSchemesAsPrivileged([
    {
      scheme: LOCAL_HTML_SCHEME,
      privileges: { standard: true }
    },
    {
      scheme: 'surf',
      privileges: {
        standard: true,
        supportFetchAPI: true,
        secure: true,
        corsEnabled: true,
        stream: true
      }
    },
    {
      scheme: 'surf-internal',
      privileges: {
        standard: true,
        supportFetchAPI: true,
        allowServiceWorkers: true,
        secure: true,
        corsEnabled: true,
        bypassCSP: true,
        stream: true,
        // The app UI (several MB of JS) is served from this scheme. Without this V8 compiled
        // it from scratch on every launch; with it, warm starts reuse the cached bytecode.
        codeCache: true
      }
    },
    {
      scheme: 'surflet',
      privileges: {
        standard: true,
        supportFetchAPI: true,
        secure: true,
        corsEnabled: true,
        stream: true
      }
    }
  ])
}

const handleOpenUrl = (url: string) => {
  try {
    if (!isSafeExternalOpenUrl(url)) {
      if (url) log.warn('Rejected external open URL with unsupported scheme')
      return
    }

    if (!isAppSetup) {
      log.warn('App not setup yet, cannot handle open URL')
      return
    }

    const mainWindow = getMainWindow()

    if (!mainWindow || mainWindow?.isDestroyed()) {
      log.warn('No main window found')
      if (canReopenMainWindow()) {
        IPC_EVENTS_MAIN.appReady.once(() => handleOpenUrl(url))
        openMainWindow()
      } else {
        log.error('There are windows, but no main window')
      }
      return
    }

    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()

    IPC_EVENTS_MAIN.openURL.sendToWebContents(mainWindow.webContents, { url, active: true })
  } catch (error) {
    log.error('Error handling open URL:', error)
  }
}

const flushLocalDocuments = () => {
  if (pendingLocalDocuments.length === 0) return

  const window = getMainWindow()
  if (!window || window.isDestroyed()) {
    if (isAppSetup && canReopenMainWindow()) {
      openMainWindow()
    }
    return
  }

  if (!localDocumentRendererReady || window.webContents.isDestroyed()) return

  if (window.isMinimized()) window.restore()
  window.focus()

  for (const filePath of pendingLocalDocuments.splice(0)) {
    try {
      IPC_EVENTS_MAIN.newWindowRequest.sendToWebContents(window.webContents, {
        url: registerDocument(filePath),
        disposition: 'foreground-tab',
        webContentsId: window.webContents.id,
        source: 'local-document'
      })
    } catch (error) {
      log.error('Failed to open local document', error)
    }
  }
}

const setupBackendServer = async (appPath: string, backendRootPath: string, userConfig: any) => {
  const backendServerPath = join(
    appPath,
    'resources',
    'bin',
    // dev: surf-backend-dev, prod: surf-backend
    // dev-windows: surf-backend-dev.exe, prod-windows: surf-backend.exe
    `surf-backend${isDev ? '-dev' : ''}${isWindows() ? '.exe' : ''}`
  )

  surfBackendManager = new SurfBackendServerManager(backendServerPath, [
    backendRootPath,
    'false',
    isDev ? CONFIG.embeddingModelMode : userConfig.settings?.embedding_model
  ])

  surfBackendManager
    .on('stdout', (data) => log.info('[backend:stdout] ', data))
    .on('stderr', (data) => log.error('[backend:stderr]', data))
    .on('error', (error) => log.error('[backend:error ]', error))
    .on('warn', (msg) => log.warn('[backend:warn  ]', msg))
    .on('info', (msg) => log.info('[backend:info  ]', msg))
    .on('exit', (code) => log.info('[backend:exit  ] code:', code))
    .on('signal', (signal) => log.info('[backend:signal] signal:', signal))

  surfBackendManager
    ?.on('ready', () => sendSurfBackendHealth(true))
    .on('close', () => sendSurfBackendHealth(false))

  IPC_EVENTS_MAIN.appReady.on(() => {
    if (surfBackendManager) {
      sendSurfBackendHealth(surfBackendManager.isHealthy)
    }
  })

  // On a new profile nothing has made this folder yet and the server exits without it. The
  // automatic restart comes too late: SFFSMain below would stay unset for the whole session.
  mkdirSync(backendRootPath, { recursive: true })
  surfBackendManager.start()
  await surfBackendManager.waitForStart()

  initializeSFFSMain()
}

const initializeApp = async () => {
  perfMark('electron-ready')
  log.log('initilizing app', is.dev ? 'in development mode' : 'in production mode')

  isAppLaunched = true
  tempCleanupInterval = setInterval(cleanupTempFiles, 60 * 60 * 1000)
  if (app.userAgentFallback) {
    app.userAgentFallback = normalizeElectronUserAgent(app.userAgentFallback, false)
  }
  electronApp.setAppUserModelId('com.nitorel.surf')

  const appPath = app.getAppPath() + (isDev ? '' : '.unpacked')
  const userDataPath = app.getPath('userData')
  const backendRootPath = join(userDataPath, 'sffs_backend')
  const userConfig = getUserConfig()

  setupIpc(backendRootPath)

  if (isDev) {
    log.log('Running in development mode, setting app icon to dev icon')
    app.dock?.setIcon(join(app.getAppPath(), 'build/resources/dev/icon.png'))
  }

  markAppAsSetup()
  setAppMenu()
  // Not awaited: the window must not wait for filter lists. Sessions created before the
  // engine is ready are queued and get blocking as soon as it loads.
  void setupAdblocker()
  void hydrateBrowserExtensions()
  void setupPhishingProtection()
  installNavigationWatchers()
  startNitorelCaptureQueueFlusher()

  IPC_EVENTS_MAIN.localDocumentsReady.on((event) => {
    const window = getMainWindow()
    if (!window || window.isDestroyed()) return
    if (event.sender !== window.webContents) return
    localDocumentRendererReady = true
    flushLocalDocuments()
  })

  // Registered before the backend wait: the renderer can report ready first, and ipcMain.once
  // drops an event that arrives before its listener (launch URL, changelog were lost).
  IPC_EVENTS_MAIN.appReady.once(async () => {
    perfMark('renderer-app-ready')
    const appIsDefaultBrowser = await isDefaultBrowser()
    if (userConfig.defaultBrowser !== appIsDefaultBrowser) {
      updateUserConfig({ defaultBrowser: appIsDefaultBrowser })
    }

    if (appOpenedWithURL) {
      handleOpenUrl(appOpenedWithURL)
    }

    if (surfBackendManager?.isHealthy) {
      sendSurfBackendHealth(true)
    }

    if (userConfig.show_changelog) {
      ipcSenders.openChangelog()
      updateUserConfig({ show_changelog: false })
    }
  })

  perfMark('before-create-window')
  openMainWindow()
  perfMark('window-created')

  try {
    await setupBackendServer(appPath, backendRootPath, userConfig)
    perfMark('backend-ready')
  } catch (err) {
    log.error(`failed to start the surf backend process: ${err}`)
  }

  const mainWindow = getMainWindow()
  if (mainWindow) {
    const crashHandler = CrashHandler.getInstance()
    crashHandler.initialize(mainWindow)
  }
}

/*
 * Linux: connect directly unless the user chose the system proxy (Settings → Gizlilik,
 * --use-system-proxy or NITOREL_SURF_SYSTEM_PROXY=1). See proxyPolicy.ts for why.
 */
const configureProxy = (useSystemProxySetting: unknown) => {
  const cl = app.commandLine
  const bypass = shouldBypassSystemProxy({
    platform: process.platform,
    argv: process.argv,
    env: process.env,
    hasExplicitProxySwitch: cl.hasSwitch('proxy-server') || cl.hasSwitch('proxy-pac-url'),
    useSystemProxySetting
  })
  if (!bypass) return
  cl.appendSwitch('no-proxy-server')
  // The Rust backend (reqwest) and the backend server read the same variables.
  for (const key of PROXY_ENV_KEYS) delete process.env[key]
}

const setupApplication = () => {
  // Chromium's built-in certificate validation remains authoritative. Never opt
  // into an invalid certificate, including in the isolated diagnostic window.
  if (app.isPackaged && UNSAFE_SECURITY_SWITCHES.some((flag) => app.commandLine.hasSwitch(flag))) {
    console.error('Nitorel Surf: unsafe security switches are not supported in production.')
    app.exit(1)
    return
  }
  app.on('certificate-error', (event, _contents, _url, _error, _certificate, callback) => {
    event.preventDefault()
    callback(false)
  })
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.nitorel.surf')
  }
  // Chromium arayüz dili (yerleşik diyaloglar, tarih seçiciler, PDF görüntüleyici) Türkçe olsun.
  if (!app.commandLine.hasSwitch('lang')) app.commandLine.appendSwitch('lang', 'tr')
  if (
    !app.commandLine.hasSwitch('disable-gpu') &&
    !app.commandLine.hasSwitch('enable-gpu-rasterization')
  ) {
    app.commandLine.appendSwitch('enable-gpu-rasterization')
  }
  // On tiling Wayland/X11 desktops (e.g. Hyprland/Omarchy, Sway), Chromium defaults to
  // basic_text unless libsecret is selected; prefer gnome-libsecret when D-Bus is active.
  if (
    process.platform === 'linux' &&
    !app.commandLine.hasSwitch('password-store') &&
    process.env.DBUS_SESSION_BUS_ADDRESS &&
    !/\b(kde|plasma|gnome|xfce|mate|cinnamon)\b/i.test(process.env.XDG_CURRENT_DESKTOP ?? '')
  ) {
    app.commandLine.appendSwitch('password-store', 'gnome-libsecret')
  }
  // The bare diagnostic window keeps the direct connection; the profile's choice is read below.
  if (process.env.NITOREL_SURF_BARE) configureProxy(false)
  // Diagnostic mode must configure its own paths before the normal profile is touched.
  if (runBareModeIfRequested()) return
  initializePaths()
  const gotTheLock = app.requestSingleInstanceLock()

  if (!gotTheLock) {
    app.quit()
    return
  }
  // Read once the profile path is set; switches still apply because the app is not ready yet.
  configureProxy(getUserConfig().settings?.use_system_proxy)

  appOpenedWithURL = extractLaunchUrl(process.argv)
  pendingLocalDocuments = extractLocalDocumentPaths(process.argv, process.cwd())

  app
    .on('browser-window-blur', unregisterShortcuts)
    .on('browser-window-focus', registerShortcuts)
    .on('browser-window-blur', () => ipcSenders.browserFocusChanged('unfocused'))
    .on('browser-window-focus', () => ipcSenders.browserFocusChanged('focused'))
    .on('second-instance', (_event, commandLine, workingDirectory) => {
      const localPaths = extractLocalDocumentPaths(commandLine, workingDirectory)
      const targetUrl = extractLaunchUrl(commandLine)

      if (localPaths.length) {
        pendingLocalDocuments.push(...localPaths)
        flushLocalDocuments()
      }

      if (targetUrl) {
        handleOpenUrl(targetUrl)
      } else if (!localPaths.length) {
        const mainWindow = getMainWindow()
        if (mainWindow && !mainWindow.isDestroyed()) {
          if (mainWindow.isMinimized()) mainWindow.restore()
          if (!mainWindow.isVisible()) mainWindow.show()
          mainWindow.focus()
        } else if (isAppLaunched && !quitCleanupInFlight) {
          // A launch must never silently do nothing: reopen the UI if this instance has none.
          log.warn('second instance launched while no main window exists, reopening it')
          openMainWindow()
        }
      }
    })
    .on('browser-window-created', (_, window) => {
      optimizer.watchWindowShortcuts(window)
      window.once('closed', () => setImmediate(destroyOrphanedHiddenWindows))
    })
    .on('window-all-closed', () => {
      unregisterShortcuts()
      if (!isMac()) app.quit()
    })

  app
    .on('open-url', (event, url) => {
      event.preventDefault()
      if (isAppLaunched) handleOpenUrl(url)
      else appOpenedWithURL = url
    })
    // macOS hands over files opened from Finder or dropped on the Dock icon here, not in argv.
    // Before the window is ready they wait in the same list as launch arguments.
    .on('open-file', (event, filePath) => {
      event.preventDefault()
      const localPaths = extractLocalDocumentPaths(['', filePath])
      if (!localPaths.length) return
      pendingLocalDocuments.push(...localPaths)
      flushLocalDocuments()
    })
    .on('activate', () => {
      const mainWindow = getMainWindow()
      if (isAppLaunched && (!mainWindow || mainWindow.isDestroyed()) && canReopenMainWindow()) {
        openMainWindow()
      }
    })
    .on('will-quit', (event) => {
      if (quitCleanupDone) return
      event.preventDefault()
      if (quitCleanupInFlight) return
      quitCleanupInFlight = true
      if (tempCleanupInterval) {
        clearInterval(tempCleanupInterval)
        tempCleanupInterval = null
      }
      stopNitorelCaptureQueueFlusher()
      surfBackendManager?.stop()
      const finishQuit = () => {
        if (quitCleanupDone) return
        quitCleanupDone = true
        app.quit()
        // A quit that stalls (a stuck window or native handle) would keep the single-instance
        // lock and block every later launch. Force the exit if it has not happened by now.
        setTimeout(() => app.exit(0), 3000).unref()
      }
      const deadline = setTimeout(finishQuit, 2000)
      deadline.unref()
      void cleanupTempFiles()
        .catch((error) => log.error('temp cleanup failed on quit:', error))
        .finally(() => {
          clearTimeout(deadline)
          finishQuit()
        })
    })

  registerProtocols()
  app.whenReady().then(() => {
    const ecsComponents = (electronModule as unknown as { components?: EcsComponentsApi })
      .components
    // Non-blocking: network or CDM failures must never prevent normal browser startup.
    void prepareWidevineCdm(ecsComponents, { logger: log })
    return initializeApp()
  })
}

setupApplication()
