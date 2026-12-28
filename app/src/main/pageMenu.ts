import { BrowserWindow, Menu, type MenuItemConstructorOptions } from 'electron'
import { IPC_EVENTS_MAIN, type PageMenuActionPayload, type PageMenuEntry } from '@deta/services/ipc'
import { useLogScope } from '@deta/utils'
import { getViewManager } from './mainWindow'
import { isSelectablePageMenuId } from './pageMenuPolicy'
import type { WCView } from './viewManager'

/*
 * Draws the right-click menu of page views in Nitorel's own style. The menu lives in a transparent
 * overlay view that covers the window while it is open, so a click anywhere else closes it. The
 * overlay is only attached once its document answered: if it cannot load, the system menu opens
 * instead, and the window is never left behind an invisible layer.
 */

const log = useLogScope('PageMenu')

export const PAGE_MENU_OVERLAY_ID = 'nitorel-page-menu'
const READY_TIMEOUT_MS = 2000

type Session = {
  token: string
  target: Electron.WebContents
  entries: PageMenuEntry[]
  run: (id: string) => void
  dispose: () => void
}

let session: Session | null = null
let seq = 0
let readyView: WCView | null = null
let pendingReady: {
  view: WCView
  promise: Promise<boolean>
  resolve: (ok: boolean) => void
} | null = null

function ensureOverlay(): Promise<WCView | null> {
  const manager = getViewManager()
  if (!manager) return Promise.resolve(null)

  const existing = manager.views.get(PAGE_MENU_OVERLAY_ID)
  if (existing && existing === readyView && !existing.wcv.webContents.isDestroyed()) {
    return Promise.resolve(existing)
  }
  if (existing && pendingReady?.view === existing) {
    return pendingReady.promise.then((ok) => (ok ? existing : null))
  }
  if (existing) manager.destroyView(existing)

  // Creating an overlay makes it the active one; the menu must not displace what is showing.
  const previousOverlayId = manager.activeOverlayViewId
  const view = manager.createOverlayView({
    id: PAGE_MENU_OVERLAY_ID,
    overlayId: 'page-menu'
  })
  manager.activeOverlayViewId = previousOverlayId

  let resolve: (ok: boolean) => void = () => {}
  const promise = new Promise<boolean>((done) => (resolve = done))
  const pending = { view, promise, resolve }
  pendingReady = pending
  const timer = setTimeout(() => resolve(false), READY_TIMEOUT_MS)

  view.wcv.webContents.once('render-process-gone', () => {
    resolve(false)
    if (readyView === view) readyView = null
    closePageMenu(false)
    if (manager.views.get(PAGE_MENU_OVERLAY_ID) === view) manager.destroyView(view)
  })
  view.wcv.webContents.on('blur', () => closePageMenu(false))

  return promise.then((ok) => {
    clearTimeout(timer)
    if (pendingReady === pending) pendingReady = null
    if (ok) {
      readyView = view
      return view
    }
    log.warn('menu overlay did not become ready, using the system menu')
    if (manager.views.get(PAGE_MENU_OVERLAY_ID) === view) manager.destroyView(view)
    return null
  })
}

function showNativeMenu(
  target: Electron.WebContents,
  entries: PageMenuEntry[],
  run: (id: string) => void
) {
  const toTemplate = (list: PageMenuEntry[]): MenuItemConstructorOptions[] =>
    list.map((entry) => {
      if (entry.type === 'separator') return { type: 'separator' }
      const label = entry.label.replace(/&/g, '&&')
      if (entry.type === 'submenu') return { label, submenu: toTemplate(entry.items) }
      return { label, enabled: !entry.disabled, click: () => run(entry.id) }
    })
  const window = BrowserWindow.fromWebContents(target) ?? undefined
  Menu.buildFromTemplate(toTemplate(entries)).popup({ window })
}

export async function showPageMenu(
  target: Electron.WebContents,
  point: { x: number; y: number },
  entries: PageMenuEntry[],
  run: (id: string) => void
): Promise<void> {
  closePageMenu(false)
  if (entries.length === 0) return

  const manager = getViewManager()
  const token = `menu-${++seq}`
  const isMainChrome = () =>
    Boolean(manager && !manager.window.isDestroyed() && manager.window.webContents === target)
  // Popup windows, embedded webviews and overlays are not page views of the main window.
  const findPage = () =>
    [...(manager?.views.values() ?? [])].find(
      (view) => !view.isOverlay && view.attached && view.wcv.webContents === target
    )
  if (!manager || (!isMainChrome() && !findPage())) return showNativeMenu(target, entries, run)

  const overlay = await ensureOverlay()
  if (token !== `menu-${seq}` || target.isDestroyed() || manager.window.isDestroyed()) return
  const mainChrome = isMainChrome()
  const page = mainChrome ? null : findPage()
  if (!mainChrome && !page) return
  if (!overlay) return showNativeMenu(target, entries, run)

  const close = () => closePageMenu(false)
  target.once('destroyed', close)
  if (!mainChrome) target.once('did-navigate', close)
  manager.window.once('resize', close)
  session = {
    token,
    target,
    entries,
    run,
    dispose: () => {
      target.removeListener('destroyed', close)
      if (!mainChrome) target.removeListener('did-navigate', close)
      if (!manager.window.isDestroyed()) manager.window.removeListener('resize', close)
    }
  }

  const bounds = page ? page.getBounds() : { x: 0, y: 0 }
  const { width, height } = manager.window.contentView.getBounds()
  overlay.setBounds({ x: 0, y: 0, width, height })
  IPC_EVENTS_MAIN.pageMenuUpdate.sendToWebContents(overlay.wcv.webContents, {
    visible: true,
    token,
    x: bounds.x + point.x,
    y: bounds.y + point.y,
    entries
  })
  manager.bringViewToFront(PAGE_MENU_OVERLAY_ID)
  overlay.focus()
}

export function closePageMenu(restoreFocus: boolean): void {
  const current = session
  if (!current) return
  session = null
  current.dispose()

  const manager = getViewManager()
  const view = manager?.views.get(PAGE_MENU_OVERLAY_ID)
  if (view && !view.wcv.webContents.isDestroyed()) {
    IPC_EVENTS_MAIN.pageMenuUpdate.sendToWebContents(view.wcv.webContents, {
      visible: false,
      token: current.token
    })
    manager?.hideView(PAGE_MENU_OVERLAY_ID)
  }
  if (restoreFocus && !current.target.isDestroyed()) current.target.focus()
}

/** Answers from the menu document. The sender must be the menu overlay itself. */
export function handlePageMenuAction(senderId: number, payload: PageMenuActionPayload): void {
  const view = getViewManager()?.views.get(PAGE_MENU_OVERLAY_ID)
  if (!view || view.wcv.webContents.isDestroyed() || view.wcv.webContents.id !== senderId) return

  if (payload.type === 'ready') {
    if (pendingReady?.view === view) pendingReady.resolve(true)
    return
  }
  const current = session
  if (!current || payload.token !== current.token) return
  if (payload.type === 'close') return closePageMenu(true)
  if (payload.type === 'select' && isSelectablePageMenuId(current.entries, payload.id)) {
    closePageMenu(true)
    current.run(payload.id)
  }
}
