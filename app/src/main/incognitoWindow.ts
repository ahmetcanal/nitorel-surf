import { BrowserWindow, Menu, WebContentsView, clipboard, dialog, ipcMain, session } from 'electron'
import { attachChromeContextMenu, attachIsolatedContextMenu } from './contextMenu'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { is } from '@electron-toolkit/utils'
import { appIcon } from './appIcon'
import { clearSessionPermissions, getUserConfig } from './config'
import { detachAdblockerFromPartition, setAdblockerState } from './adblocker'
import { httpsNavigationDecision } from './httpsPolicy'
import { cleanNavigationDecision, phishingDecision } from './navigationProtection'
import { setupPermissionHandlers } from './permissionHandler'
import { applySpellcheckToSession } from './privacyTools'
import { normalizeElectronUserAgent } from './utils'
import { withChromiumClientHints } from './userAgent'
import { getWebRequestManager } from './webRequestManager'
import { resolveIncognitoAddress } from './incognitoAddress'
import { isBlockedGuestPopup } from './guestPopupPolicy'
import { isolatedPopupWindowOptions, isolatedWindowOpenDecision } from './oauthPopupPolicy'
import {
  isWorkspaceWebUrl,
  workspaceSessionPartition,
  type WorkspaceSession
} from './workspaceSessionPolicy'
import { MAX_WORKSPACE_TABS, WorkspaceTabs } from './workspaceTabsModel'
import { workspaceLockBlocks } from './workspaceLock'
import {
  clearWorkspaceExtensions,
  hydrateWorkspaceExtensions,
  installWorkspaceExtension,
  listWorkspaceExtensions,
  openWorkspaceExtensionPage,
  removeWorkspaceExtension
} from './workspaceExtensions'

const TOOLBAR_HEIGHT = 50

interface IncognitoInstance {
  win: BrowserWindow
  view: WebContentsView
  partition: string
  viewAttached: boolean
  workspace?: WorkspaceSession
  workspaceTabs?: WorkspaceTabs<WebContentsView>
  startedTabs?: Set<number>
}

const instances = new Map<number, IncognitoInstance>()
let ipcRegistered = false
const resettingWorkspaceIds = new Set<string>()

export function isWorkspaceSessionResetting(id: string): boolean {
  return resettingWorkspaceIds.has(id)
}

function findWorkspaceWindow(id: string): IncognitoInstance | undefined {
  return [...instances.values()].find((i) => i.workspace?.id === id && !i.win.isDestroyed())
}

export function hasWorkspaceWindow(id: string): boolean {
  return Boolean(findWorkspaceWindow(id))
}

// Clear only an explicitly confirmed, closed independent profile. No filesystem
// directory deletion, shared partition access, or cookie export.
export async function resetWorkspaceSession(
  workspace: WorkspaceSession,
  authorized = false
): Promise<boolean> {
  if (!authorized && workspaceLockBlocks(workspace.id)) return false
  if (resettingWorkspaceIds.has(workspace.id)) return false
  if (findWorkspaceWindow(workspace.id)) {
    await dialog.showMessageBox({
      type: 'info',
      message: 'Önce izole oturum penceresini kapatın.',
      detail: workspace.name
    })
    return false
  }
  resettingWorkspaceIds.add(workspace.id)
  try {
    const answer = await dialog.showMessageBox({
      type: 'warning',
      buttons: ['Vazgeç', 'Bu oturumu temizle'],
      defaultId: 0,
      cancelId: 0,
      title: 'İzole oturumu temizle',
      message: `${workspace.name} izole oturumu temizlensin mi?`,
      detail:
        'Bu oturumun çerezleri, site depolaması, önbelleği ve kayıtlı site izinleri temizlenir. Yeniden giriş yapmanız gerekir. Ana tarayıcı, diğer çalışma alanları, koleksiyonlar ve indirilen dosyalar etkilenmez.'
    })
    if (answer.response !== 1 || findWorkspaceWindow(workspace.id)) return false
    const target = session.fromPartition(workspaceSessionPartition(workspace.id))
    const storagePath = target.getStoragePath()
    if (!storagePath || storagePath === session.fromPartition('persist:horizon').getStoragePath()) {
      throw new Error('Independent storage path unavailable')
    }
    await target.closeAllConnections()
    await clearWorkspaceExtensions(workspace.id)
    await target.clearStorageData()
    await target.clearCache()
    await target.clearAuthCache()
    clearSessionPermissions(storagePath)
    target.flushStorageData()
    await target.cookies.flushStore()
    await dialog.showMessageBox({
      type: 'info',
      message: 'İzole oturum temizlendi.',
      detail: workspace.name
    })
    return true
  } catch {
    await dialog.showMessageBox({
      type: 'error',
      message: 'Oturum temizliği tamamlanamadı.',
      detail: 'Bazı veriler temizlenmiş olabilir. Ana tarayıcıya veya diğer profillere dokunulmadı.'
    })
    return false
  } finally {
    resettingWorkspaceIds.delete(workspace.id)
  }
}

function ensureIncognitoIpc() {
  if (ipcRegistered) return
  ipcRegistered = true

  const getInstance = (event: Electron.IpcMainEvent): IncognitoInstance | undefined => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return undefined
    const inst = instances.get(win.id)
    if (!inst || inst.win.webContents.id !== event.sender.id) return undefined
    const frame = event.senderFrame
    const mainFrame = event.sender.mainFrame
    if (
      !frame ||
      frame.processId !== mainFrame.processId ||
      frame.routingId !== mainFrame.routingId
    )
      return undefined
    return inst
  }

  ipcMain.on('incognito:navigate', (event, rawInput: unknown) => {
    const inst = getInstance(event)
    if (!inst || typeof rawInput !== 'string') return
    const engine = getUserConfig().settings?.search_engine || 'google'
    const target = resolveIncognitoAddress(rawInput, engine)
    if (!target || (inst.workspace && !isWorkspaceWebUrl(target))) return
    navigateInstance(inst, target)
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
    const inst = getInstance(event)
    if (!inst) return
    if (inst.workspace) addWorkspaceTab(inst)
    else createIncognitoWindow()
  })
  ipcMain.on('workspace-tab:select', (event, id: unknown) => {
    const inst = getInstance(event)
    if (inst?.workspace && typeof id === 'number' && Number.isSafeInteger(id))
      selectWorkspaceTab(inst, id)
  })
  ipcMain.on('workspace-tab:close', (event, id: unknown) => {
    const inst = getInstance(event)
    if (inst?.workspace && typeof id === 'number' && Number.isSafeInteger(id))
      closeWorkspaceTab(inst, id)
  })
}

function detachActiveWorkspaceView(inst: IncognitoInstance) {
  if (!inst.viewAttached) return
  inst.win.contentView.removeChildView(inst.view)
  inst.viewAttached = false
}

function showWorkspaceView(inst: IncognitoInstance, view: WebContentsView) {
  inst.view = view
  if (inst.startedTabs?.has(view.webContents.id)) {
    inst.win.contentView.addChildView(view)
    inst.viewAttached = true
    syncBounds(inst)
  }
  pushState(inst)
  if (inst.viewAttached) view.webContents.focus()
  else {
    inst.win.webContents.focus()
    inst.win.webContents.send('incognito:focus-address')
  }
}

function selectWorkspaceTab(inst: IncognitoInstance, id: number) {
  const tabs = inst.workspaceTabs
  if (!tabs || tabs.activeId === id || inst.win.isDestroyed()) return
  const target = tabs.tabs.get(id)
  if (!target || target.webContents.isDestroyed()) return
  detachActiveWorkspaceView(inst)
  tabs.select(id)
  showWorkspaceView(inst, target)
}

function addWorkspaceTab(inst: IncognitoInstance, url?: string): boolean {
  const tabs = inst.workspaceTabs
  if (!inst.workspace || !tabs || inst.win.isDestroyed() || tabs.tabs.size >= MAX_WORKSPACE_TABS)
    return false
  if (url !== undefined && !isWorkspaceWebUrl(url)) return false
  // No renderer-selected partition or pooled view: use the owner's exact session.
  const ownedSession = session.fromPartition(workspaceSessionPartition(inst.workspace.id))
  if (inst.partition !== workspaceSessionPartition(inst.workspace.id)) return false
  const view = new WebContentsView({
    webPreferences: {
      session: ownedSession,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
      spellcheck: getUserConfig().settings?.spellcheck_enabled !== false
    }
  })
  if (!tabs.add(view.webContents.id, view)) {
    view.webContents.close()
    return false
  }
  detachActiveWorkspaceView(inst)
  bindInstanceView(inst, view)
  showWorkspaceView(inst, view)
  if (url) navigateInstance(inst, url)
  return true
}

function closeWorkspaceTab(inst: IncognitoInstance, id: number) {
  const tabs = inst.workspaceTabs
  const target = tabs?.tabs.get(id)
  if (!tabs || !target || inst.win.isDestroyed()) return
  if (tabs.tabs.size === 1) {
    inst.win.close()
    return
  }
  const wasActive = tabs.activeId === id
  if (wasActive) detachActiveWorkspaceView(inst)
  tabs.remove(id)
  inst.startedTabs?.delete(id)
  if (!target.webContents.isDestroyed()) target.webContents.close()
  if (wasActive) {
    const next = tabs.activeId === null ? undefined : tabs.tabs.get(tabs.activeId)
    if (next) showWorkspaceView(inst, next)
  } else pushState(inst)
}

function navigateInstance(inst: IncognitoInstance, url: string) {
  if (inst.win.isDestroyed() || inst.view.webContents.isDestroyed()) return
  if (inst.workspace && !isWorkspaceWebUrl(url)) return
  inst.startedTabs?.add(inst.view.webContents.id)
  if (!inst.viewAttached) {
    inst.win.contentView.addChildView(inst.view)
    inst.viewAttached = true
    syncBounds(inst)
  }
  void inst.view.webContents.loadURL(url).catch(() => pushState(inst))
  inst.view.webContents.focus()
}

function syncBounds(inst: IncognitoInstance) {
  if (inst.win.isDestroyed() || !inst.viewAttached) return
  const [width, height] = inst.win.getContentSize()
  const toolbarHeight = TOOLBAR_HEIGHT + (inst.workspace ? 38 : 0)
  inst.view.setBounds({
    x: 0,
    y: toolbarHeight,
    width: Math.max(0, width),
    height: Math.max(0, height - toolbarHeight)
  })
}

function pushState(inst: IncognitoInstance) {
  if (inst.win.isDestroyed() || inst.view.webContents.isDestroyed()) return
  const url = inst.viewAttached ? inst.view.webContents.getURL() : ''
  const title = inst.viewAttached ? inst.view.webContents.getTitle() : ''
  const label = inst.workspace ? `${inst.workspace.name} · İzole Oturum` : 'Gizli Pencere'
  inst.win.setTitle(title ? `${title} — ${label}` : `${label} — Nitorel Surf`)
  inst.win.webContents.send('incognito:state', {
    url,
    title,
    workspaceName: inst.workspace?.name ?? null,
    activeWorkspaceTabId: inst.workspaceTabs?.activeId ?? null,
    workspaceTabs: inst.workspaceTabs
      ? [...inst.workspaceTabs.tabs].map(([id, tab]) => ({
          id,
          title:
            tab.webContents.isDestroyed() || !inst.startedTabs?.has(id)
              ? 'Yeni sekme'
              : tab.webContents.getTitle() || 'Yükleniyor…'
        }))
      : undefined,
    workspaceTabLimit: MAX_WORKSPACE_TABS,
    canGoBack: inst.viewAttached && inst.view.webContents.navigationHistory.canGoBack(),
    canGoForward: inst.viewAttached && inst.view.webContents.navigationHistory.canGoForward(),
    isLoading: inst.viewAttached && inst.view.webContents.isLoading(),
    isSecure: url.startsWith('https://')
  })
}

/**
 * Sign-in popups ("Google ile giriş yap") must stay real child windows in the same session, or
 * `window.opener` is lost and the page never hears back. Everything else becomes a tab.
 */
function isolatedPopupResponse(
  details: Electron.HandlerDetails,
  ownSession: Electron.Session
): Electron.WindowOpenHandlerResponse | null {
  if (isBlockedGuestPopup(details.url)) return { action: 'deny' }
  const decision = isolatedWindowOpenDecision(details)
  if (decision === 'deny') return { action: 'deny' }
  if (decision !== 'popup') return null
  return {
    action: 'allow',
    outlivesOpener: false,
    overrideBrowserWindowOptions: isolatedPopupWindowOptions(ownSession)
  }
}

/** Loads a non-popup `window.open` as a tab (isolated profile) or in place (private window). */
function openInInstance(inst: IncognitoInstance, target: Electron.WebContents, url: string) {
  const { workspace } = inst
  const resolved = resolveIncognitoAddress(url)
  if (resolved && (!workspace || isWorkspaceWebUrl(url))) {
    if (workspace) addWorkspaceTab(inst, resolved)
    else void target.loadURL(resolved).catch(() => pushState(inst))
  }
}

/** A sign-in popup keeps the isolated session, web-only navigation and the same popup rules. */
function bindIsolatedPopup(inst: IncognitoInstance, child: BrowserWindow) {
  const contents = child.webContents
  child.setMenu(null)
  const guard = (event: Electron.Event, url?: string) => {
    const target = typeof url === 'string' ? url : (event as Electron.Event & { url?: string }).url
    if (!isWorkspaceWebUrl(target)) event.preventDefault()
  }
  contents.on('will-navigate', guard)
  contents.on('will-redirect', guard)
  contents.setWindowOpenHandler((details) => {
    const popup = isolatedPopupResponse(details, contents.session)
    if (popup) return popup
    if (!inst.win.isDestroyed()) openInInstance(inst, contents, details.url)
    return { action: 'deny' }
  })
  contents.on('did-create-window', (nested) => bindIsolatedPopup(inst, nested))
  attachIsolatedContextMenu(contents)
}

function bindInstanceView(inst: IncognitoInstance, view: WebContentsView) {
  const { workspace, win } = inst
  if (workspace) {
    const guard = (event: Electron.Event, url?: string) => {
      const target =
        typeof url === 'string' ? url : (event as Electron.Event & { url?: string }).url
      if (!isWorkspaceWebUrl(target)) event.preventDefault()
    }
    view.webContents.on('will-navigate', guard)
    view.webContents.on('will-redirect', guard)
  }
  view.webContents.setWindowOpenHandler((details) => {
    const popup = isolatedPopupResponse(details, view.webContents.session)
    if (popup) return popup
    openInInstance(inst, view.webContents, details.url)
    return { action: 'deny' }
  })
  view.webContents.on('did-create-window', (child) => bindIsolatedPopup(inst, child))
  attachIsolatedContextMenu(view.webContents, {
    openLink: (url) => openInInstance(inst, view.webContents, url)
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
      if (!workspace) createIncognitoWindow()
    } else if (workspace && mod && !input.alt && !input.shift && key === 't') {
      event.preventDefault()
      addWorkspaceTab(inst)
    } else if (mod && !input.alt && input.shift && key === 'c') {
      const currentUrl = view.webContents.getURL()
      if (currentUrl) {
        event.preventDefault()
        clipboard.writeText(currentUrl)
      }
    } else if (mod && !input.alt && !input.shift && key === 'w') {
      event.preventDefault()
      if (workspace) closeWorkspaceTab(inst, view.webContents.id)
      else win.close()
    }
  })
}

function refreshWorkspaceExtensionsMenu(inst: IncognitoInstance): void {
  const { workspace, win } = inst
  if (!workspace || win.isDestroyed()) return
  void listWorkspaceExtensions(workspace.id)
    .then((entries) => {
      if (win.isDestroyed()) return
      win.setMenu(
        Menu.buildFromTemplate([
          {
            label: 'Düzen',
            submenu: [
              { label: 'Geri Al', role: 'undo' },
              { label: 'Yinele', role: 'redo' },
              { type: 'separator' },
              { label: 'Kes', role: 'cut' },
              { label: 'Kopyala', role: 'copy' },
              { label: 'Yapıştır', role: 'paste' },
              { label: 'Sil', role: 'delete' },
              { label: 'Tümünü Seç', role: 'selectAll' }
            ]
          },
          {
            label: 'Eklentiler',
            submenu: [
              {
                label: 'Klasörden eklenti yükle (unpacked)…',
                click: () => {
                  void installWorkspaceExtension(win, workspace).then((res) => {
                    refreshWorkspaceExtensionsMenu(inst)
                    if (res.ok && !inst.view.webContents.isDestroyed()) {
                      inst.view.webContents.reload()
                    } else if (res.error && !win.isDestroyed()) {
                      void dialog.showMessageBox(win, {
                        type: 'warning',
                        title: 'Eklenti yüklenemedi',
                        message: res.error
                      })
                    }
                  })
                }
              },
              { type: 'separator' },
              ...(entries.length
                ? entries.map((ext) => ({
                    label: `${ext.name} (${ext.version})`,
                    submenu: [
                      {
                        label: 'İzinleri görüntüle…',
                        click: () => {
                          if (win.isDestroyed()) return
                          void dialog.showMessageBox(win, {
                            type: 'info',
                            title: `${ext.name} · İzinler`,
                            message: `${ext.name} ${ext.version} (MV${ext.manifestVersion})`,
                            detail: `Çalışma alanı: ${workspace.name}\n\nBildirilen izinler:\n${ext.permissions.join('\n') || 'Yok'}`
                          })
                        }
                      },
                      {
                        label: 'Eklenti sayfası',
                        enabled: Boolean(ext.popupPath && ext.loaded),
                        click: () =>
                          openWorkspaceExtensionPage(win, workspace.id, ext.id, ext.popupPath)
                      },
                      {
                        label: 'Ayarlar',
                        enabled: Boolean(ext.optionsPath && ext.loaded),
                        click: () =>
                          openWorkspaceExtensionPage(win, workspace.id, ext.id, ext.optionsPath)
                      },
                      { type: 'separator' as const },
                      {
                        label: 'Kaldır',
                        click: () => {
                          void removeWorkspaceExtension(workspace.id, ext.id).then(() => {
                            refreshWorkspaceExtensionsMenu(inst)
                            if (!inst.view.webContents.isDestroyed()) inst.view.webContents.reload()
                          })
                        }
                      }
                    ]
                  }))
                : [{ label: 'Bu çalışma alanında eklenti yok', enabled: false }])
            ]
          }
        ])
      )
      win.setMenuBarVisibility(true)
    })
    .catch(() => {})
}

export function createIncognitoWindow(
  initialUrl?: string,
  workspace?: WorkspaceSession,
  authorized = false
): BrowserWindow {
  if (workspace && !authorized && workspaceLockBlocks(workspace.id))
    throw new Error('Workspace locked')
  ensureIncognitoIpc()

  if (workspace) {
    if (isWorkspaceSessionResetting(workspace.id))
      throw new Error('Workspace session reset in progress')
    const existing = findWorkspaceWindow(workspace.id)
    if (existing) {
      existing.workspace = workspace
      if (initialUrl !== undefined && !addWorkspaceTab(existing, initialUrl)) {
        throw new Error('Workspace tab could not be opened')
      }
      pushState(existing)
      existing.win.show()
      existing.win.focus()
      return existing.win
    }
  }
  // A workspace partition is persistent; ordinary incognito remains ephemeral.
  const partition = workspace
    ? workspaceSessionPartition(workspace.id)
    : `incognito-${randomUUID()}`
  const incSession = session.fromPartition(partition)
  const ua = normalizeElectronUserAgent(incSession.getUserAgent(), false)
  incSession.setUserAgent(ua)
  setupPermissionHandlers(incSession)
  applySpellcheckToSession(incSession)

  const config = getUserConfig()
  if (config.settings?.adblockerEnabled !== false) {
    try {
      setAdblockerState(partition, true, { persist: false })
    } catch (error) {
      console.error('[Incognito] Failed to attach adblocker to partition:', partition, error)
    }
  }

  const removeHttpsHook = getWebRequestManager().addBeforeRequest(
    incSession,
    (details, callback) => {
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
      callback(cleanNavigationDecision(details) ?? {})
    }
  )

  // Same Client Hints as navigator.userAgentData across main frames, iframes and XHR/fetch (see userAgent.ts).
  const removeClientHintsHook = getWebRequestManager().addBeforeSendHeaders(
    incSession,
    (details, callback) => {
      callback({ requestHeaders: withChromiumClientHints(details.requestHeaders, details.url) })
    }
  )

  const win = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 560,
    minHeight: 400,
    backgroundColor: '#171513',
    title: workspace
      ? `${workspace.name} · İzole Oturum — Nitorel Surf`
      : 'Gizli Pencere — Nitorel Surf',
    autoHideMenuBar: !workspace,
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
    viewAttached: false,
    workspace,
    workspaceTabs: workspace ? new WorkspaceTabs<WebContentsView>() : undefined,
    startedTabs: workspace ? new Set<number>() : undefined
  }
  inst.workspaceTabs?.add(view.webContents.id, view)
  instances.set(win.id, inst)
  // The privileged local toolbar must never become a remote document.
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.on('will-redirect', (event) => event.preventDefault())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  attachChromeContextMenu(win.webContents)
  bindInstanceView(inst, view)
  if (workspace) {
    refreshWorkspaceExtensionsMenu(inst)
    void hydrateWorkspaceExtensions(workspace.id).then(() => refreshWorkspaceExtensionsMenu(inst))
  }
  win.webContents.on('did-finish-load', () => pushState(inst))

  win.on('resize', () => syncBounds(inst))
  win.on('closed', () => {
    instances.delete(win.id)
    removeHttpsHook?.()
    removeClientHintsHook()
    detachAdblockerFromPartition(partition)
    const ownedViews = inst.workspaceTabs ? [...inst.workspaceTabs.tabs.values()] : [view]
    for (const owned of ownedViews) {
      try {
        if (!owned.webContents.isDestroyed()) owned.webContents.close()
      } catch {
        /* already gone */
      }
    }
    inst.workspaceTabs?.tabs.clear()
    inst.startedTabs?.clear()
    if (!workspace) {
      void incSession.clearStorageData().catch(() => {})
      void incSession.clearCache().catch(() => {})
    } else {
      void incSession.cookies.flushStore().catch(() => {})
    }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/Incognito/incognito.html`)
  } else {
    void win.loadFile(join(__dirname, '../renderer', 'Incognito', 'incognito.html'))
  }

  if (initialUrl) {
    const resolved = resolveIncognitoAddress(initialUrl)
    if (resolved && (!workspace || isWorkspaceWebUrl(resolved))) {
      win.webContents.once('did-finish-load', () => {
        navigateInstance(inst, resolved)
      })
    }
  }

  return win
}
