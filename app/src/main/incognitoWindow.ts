import { BrowserWindow, WebContentsView, ipcMain, session } from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { is } from '@electron-toolkit/utils'
import { appIcon } from './appIcon'
import { getUserConfig } from './config'
import { detachAdblockerFromPartition, setAdblockerState } from './adblocker'
import { httpsNavigationDecision } from './httpsPolicy'
import { setupPermissionHandlers } from './permissionHandler'
import { applySpellcheckToSession } from './privacyTools'
import { normalizeElectronUserAgent } from './utils'
import { getWebRequestManager } from './webRequestManager'
import { resolveIncognitoAddress } from './incognitoAddress'

const TOOLBAR_HEIGHT = 50

interface IncognitoInstance {
  win: BrowserWindow
  view: WebContentsView
  partition: string
  viewAttached: boolean
}

const instances = new Map<number, IncognitoInstance>()
let ipcRegistered = false

function ensureIncognitoIpc() {
  if (ipcRegistered) return
  ipcRegistered = true

  const getInstance = (event: Electron.IpcMainEvent): IncognitoInstance | undefined => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return undefined
    const inst = instances.get(win.id)
    if (!inst || inst.win.webContents.id !== event.sender.id) return undefined
    return inst
  }

  ipcMain.on('incognito:navigate', (event, rawInput: unknown) => {
    const inst = getInstance(event)
    if (!inst || typeof rawInput !== 'string') return
    const engine = getUserConfig().settings?.search_engine || 'google'
    const target = resolveIncognitoAddress(rawInput, engine)
    if (!target) return
    if (!inst.viewAttached) {
      inst.win.contentView.addChildView(inst.view)
      inst.viewAttached = true
      syncBounds(inst)
    }
    void inst.view.webContents.loadURL(target)
    inst.view.webContents.focus()
  })

  ipcMain.on('incognito:back', (event) => {
    const inst = getInstance(event)
    if (inst?.view.webContents.navigationHistory.canGoBack()) {
      inst.view.webContents.navigationHistory.goBack()
    }
  })

  ipcMain.on('incognito:forward', (event) => {
    const inst = getInstance(event)
    if (inst?.view.webContents.navigationHistory.canGoForward()) {
      inst.view.webContents.navigationHistory.goForward()
    }
  })

  ipcMain.on('incognito:reload', (event, force: unknown) => {
    const inst = getInstance(event)
    if (!inst || !inst.viewAttached) return
    if (force) inst.view.webContents.reloadIgnoringCache()
    else inst.view.webContents.reload()
  })

  ipcMain.on('incognito:new-window', (event) => {
    if (!getInstance(event)) return
    createIncognitoWindow()
  })
}

function syncBounds(inst: IncognitoInstance) {
  if (inst.win.isDestroyed() || !inst.viewAttached) return
  const [width, height] = inst.win.getContentSize()
  inst.view.setBounds({
    x: 0,
    y: TOOLBAR_HEIGHT,
    width: Math.max(0, width),
    height: Math.max(0, height - TOOLBAR_HEIGHT)
  })
}

function pushState(inst: IncognitoInstance) {
  if (inst.win.isDestroyed() || inst.view.webContents.isDestroyed()) return
  const url = inst.viewAttached ? inst.view.webContents.getURL() : ''
  const title = inst.viewAttached ? inst.view.webContents.getTitle() : ''
  inst.win.setTitle(title ? `${title} — Gizli Pencere` : 'Gizli Pencere — Nitorel Surf')
  inst.win.webContents.send('incognito:state', {
    url,
    title,
    canGoBack: inst.viewAttached && inst.view.webContents.navigationHistory.canGoBack(),
    canGoForward: inst.viewAttached && inst.view.webContents.navigationHistory.canGoForward(),
    isLoading: inst.viewAttached && inst.view.webContents.isLoading(),
    isSecure: url.startsWith('https://')
  })
}

export function createIncognitoWindow(initialUrl?: string): BrowserWindow {
  ensureIncognitoIpc()

  // Non-persistent partition (no "persist:" prefix): kept strictly in memory.
  const partition = `incognito-${randomUUID()}`
  const incSession = session.fromPartition(partition)
  const ua = normalizeElectronUserAgent(incSession.getUserAgent(), false)
  incSession.setUserAgent(ua)
  setupPermissionHandlers(incSession)
  applySpellcheckToSession(incSession)

  const config = getUserConfig()
  if (config.settings?.adblockerEnabled !== false) {
    setAdblockerState(partition, true, { persist: false })
  }

  const removeHttpsHook = getWebRequestManager().addBeforeRequest(incSession, (details, callback) => {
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
    callback({})
  })

  const win = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 560,
    minHeight: 400,
    backgroundColor: '#171513',
    title: 'Gizli Pencere — Nitorel Surf',
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon: appIcon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/incognito.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true
    }
  })

  const view = new WebContentsView({
    webPreferences: {
      session: incSession,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      spellcheck: config.settings?.spellcheck_enabled !== false
    }
  })

  const inst: IncognitoInstance = {
    win,
    view,
    partition,
    viewAttached: false
  }
  instances.set(win.id, inst)

  view.webContents.setWindowOpenHandler((details) => {
    const resolved = resolveIncognitoAddress(details.url)
    if (resolved) {
      void view.webContents.loadURL(resolved)
    }
    return { action: 'deny' }
  })

  const emit = () => pushState(inst)
  view.webContents.on('did-navigate', emit)
  view.webContents.on('did-navigate-in-page', emit)
  view.webContents.on('did-start-loading', emit)
  view.webContents.on('did-stop-loading', emit)
  view.webContents.on('page-title-updated', emit)

  view.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return
    const mod = input.control || input.meta
    const key = input.key.toLowerCase()
    if (mod && !input.alt && !input.shift && key === 'l') {
      event.preventDefault()
      win.webContents.focus()
      win.webContents.send('incognito:focus-address')
    } else if (mod && !input.alt && key === 'r') {
      event.preventDefault()
      if (input.shift) view.webContents.reloadIgnoringCache()
      else view.webContents.reload()
    } else if (mod && !input.alt && !input.shift && key === 'p') {
      event.preventDefault()
      view.webContents.print({})
    } else if (mod && !input.alt && input.shift && key === 'p') {
      event.preventDefault()
      createIncognitoWindow()
    } else if (mod && !input.alt && !input.shift && key === 'w') {
      event.preventDefault()
      win.close()
    }
  })

  win.on('resize', () => syncBounds(inst))
  win.on('closed', () => {
    instances.delete(win.id)
    removeHttpsHook?.()
    detachAdblockerFromPartition(partition)
    try {
      if (!view.webContents.isDestroyed()) view.webContents.close()
    } catch {
      // ignore
    }
    void incSession.clearStorageData().catch(() => {})
    void incSession.clearCache().catch(() => {})
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/Incognito/incognito.html`)
  } else {
    void win.loadFile(join(__dirname, '../renderer', 'Incognito', 'incognito.html'))
  }

  if (initialUrl) {
    const resolved = resolveIncognitoAddress(initialUrl)
    if (resolved) {
      win.webContents.once('did-finish-load', () => {
        win.contentView.addChildView(view)
        inst.viewAttached = true
        syncBounds(inst)
        void view.webContents.loadURL(resolved)
      })
    }
  }

  return win
}
