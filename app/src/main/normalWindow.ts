import { BrowserWindow, WebContentsView, session } from 'electron'
import { attachChromeContextMenu, attachContextMenu } from './contextMenu'
import { copyTextInBackground } from './clipboard'
import { appIcon } from './appIcon'
import { getUserConfig } from './config'
import { applySpellcheckToSession } from './privacyTools'
import { normalizeElectronUserAgent } from './utils'
import { resolveIncognitoAddress } from './incognitoAddress'
import { assertOrdinarySessionPartition } from './workspaceSessionBoundary'
import { getMainWindow } from './mainWindow'
import { IPC_EVENTS_MAIN } from '@deta/services/ipc'
import { pickLang } from '@deta/utils/i18n'

const NORMAL_TOOLBAR_HEIGHT = 48
const NORMAL_PARTITION = 'persist:horizon'

interface NormalWindowInstance {
  win: BrowserWindow
  view: WebContentsView
}

const normalWindows = new Map<number, NormalWindowInstance>()

function buildToolbarHtml(initialUrl: string): string {
  const safeInitial = JSON.stringify(initialUrl)
  const htmlLang = pickLang('tr', 'en')
  const winTitle = pickLang('Nitorel Surf — Yeni Pencere', 'Nitorel Surf — New Window')
  const backTitle = pickLang('Geri', 'Back')
  const fwdTitle = pickLang('İleri', 'Forward')
  const reloadTitle = pickLang('Yenile', 'Reload')
  const addrPlaceholder = pickLang("Adres yaz veya web'de ara…", 'Enter URL or search the web…')
  const copyTitle = pickLang('Adresi kopyala', 'Copy address')
  const copyLabel = pickLang('Kopyala', 'Copy')
  const copiedLabel = pickLang('Kopyalandı', 'Copied')
  const toMainTitle = pickLang(
    'Ana Surf penceresinde sekme olarak aç',
    'Open as a tab in the main Surf window'
  )
  const toMainLabel = pickLang('Ana pencerede aç', 'Open in main window')
  const newWinTitle = pickLang('Yeni pencere (Ctrl+N)', 'New window (Ctrl+N)')
  return `<!doctype html>
<html lang="${htmlLang}">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';" />
  <title>${winTitle}</title>
  <style>
    :root { color-scheme: light dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0; height: 48px; padding: 0 10px;
      display: flex; align-items: center; gap: 6px;
      background: light-dark(#fbf6ec, #1b1712);
      color: light-dark(#1b1712, #f4eee3);
      border-bottom: 1px solid light-dark(rgba(27,23,18,0.14), rgba(244,238,227,0.14));
      font-family: Inter, system-ui, sans-serif;
      user-select: none;
    }
    button {
      height: 30px; min-width: 30px; padding: 0 8px;
      border: 1px solid light-dark(rgba(27,23,18,0.16), rgba(244,238,227,0.18));
      border-radius: 8px; background: transparent; color: inherit;
      font: inherit; font-size: 13px; cursor: pointer;
    }
    button:hover { background: light-dark(rgba(27,23,18,0.07), rgba(255,255,255,0.1)); }
    input {
      flex: 1; height: 32px; padding: 0 12px;
      border-radius: 9px;
      border: 1px solid light-dark(rgba(27,23,18,0.2), rgba(244,238,227,0.22));
      background: light-dark(#fffdf8, #26211c); color: inherit;
      font: inherit; font-size: 13.5px; outline: none;
      user-select: text; -webkit-user-select: text;
    }
    input:focus { border-color: #c9853e; }
  </style>
</head>
<body>
  <button id="back" title="${backTitle}">←</button>
  <button id="fwd" title="${fwdTitle}">→</button>
  <button id="reload" title="${reloadTitle}">↻</button>
  <input id="addr" type="text" placeholder="${addrPlaceholder}" autocomplete="off" spellcheck="false" />
  <button id="copy" title="${copyTitle}">${copyLabel}</button>
  <button id="toMain" title="${toMainTitle}">${toMainLabel}</button>
  <button id="newWin" title="${newWinTitle}">+</button>
  <script>
    const addr = document.getElementById('addr');
    addr.value = ${safeInitial};
    const send = (ch, arg) => window.nitorelNormalWin?.send(ch, arg);
    document.getElementById('back').onclick = () => send('back');
    document.getElementById('fwd').onclick = () => send('forward');
    document.getElementById('reload').onclick = () => send('reload');
    document.getElementById('copy').onclick = () => {
      send('copy', addr.value);
      const b = document.getElementById('copy');
      b.textContent = ${JSON.stringify(copiedLabel)};
      setTimeout(() => { b.textContent = ${JSON.stringify(copyLabel)}; }, 1100);
    };
    document.getElementById('toMain').onclick = () => send('open-in-main', addr.value);
    document.getElementById('newWin').onclick = () => send('new-window');
    addr.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); send('navigate', addr.value); addr.blur(); }
      if (e.key === 'Escape') { addr.blur(); }
    });
    window.__setNormalToolbarUrl = (u) => { if (document.activeElement !== addr) addr.value = u || ''; };
    window.__focusNormalAddr = () => { addr.focus(); addr.select(); };
  </script>
</body>
</html>`
}

/**
 * Opens an additional normal-profile browser window sharing `persist:horizon` cookies and
 * protections, giving multi-monitor users a true `Ctrl+N` / "Yeni Pencere" experience without
 * breaking mainWindow's singleton research desk state.
 */
export function createNormalBrowserWindow(initialUrl = 'https://www.google.com/'): BrowserWindow {
  assertOrdinarySessionPartition(NORMAL_PARTITION)

  const targetSession = session.fromPartition(NORMAL_PARTITION)
  applySpellcheckToSession(targetSession)

  const win = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 640,
    minHeight: 460,
    title: 'Nitorel Surf',
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon: appIcon } : {}),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      preload: undefined
    }
  })

  // Inject minimal toolbar bridge via preload-free IPC? Wait: sandboxed chrome without preload
  // cannot call ipcRenderer. Use a tiny inline bridge via executeJavaScript? No — preload is safer!
  // Let's wire keyboard shortcuts directly in main process AND load via core/incognito preload?
  // Even cleaner: handle URL navigation via custom title/hash or dedicated minimal preload!
  const view = new WebContentsView({
    webPreferences: {
      session: targetSession,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      spellcheck: getUserConfig().settings?.spellcheck_enabled !== false
    }
  })

  const ua = normalizeElectronUserAgent(view.webContents.getUserAgent())
  view.webContents.setUserAgent(ua)

  const syncBounds = () => {
    if (win.isDestroyed()) return
    const [w, h] = win.getContentSize()
    view.setBounds({
      x: 0,
      y: NORMAL_TOOLBAR_HEIGHT,
      width: Math.max(0, w),
      height: Math.max(0, h - NORMAL_TOOLBAR_HEIGHT)
    })
  }

  win.contentView.addChildView(view)
  syncBounds()
  win.on('resize', syncBounds)

  attachChromeContextMenu(win.webContents)
  attachContextMenu(view.webContents)

  const syncUrlToToolbar = (rawUrl: string) => {
    if (win.isDestroyed() || !rawUrl) return
    void win.webContents
      .executeJavaScript(`window.__setNormalToolbarUrl?.(${JSON.stringify(rawUrl)})`, true)
      .catch(() => {})
  }

  view.webContents.on('did-navigate', (_e, url) => syncUrlToToolbar(url))
  view.webContents.on('did-navigate-in-page', (_e, url) => syncUrlToToolbar(url))
  view.webContents.on('page-title-updated', (_e, title) => {
    if (!win.isDestroyed()) win.setTitle(title ? `${title} — Nitorel Surf` : 'Nitorel Surf')
  })

  view.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void view.webContents.loadURL(url)
    }
    return { action: 'deny' }
  })

  const handleShortcut = (event: Electron.Event, input: Electron.Input) => {
    if (input.type !== 'keyDown') return
    const mod = process.platform === 'darwin' ? input.meta : input.control
    if (!mod) return
    const key = input.key.toLowerCase()
    if (key === 'l') {
      event.preventDefault()
      win.webContents.focus()
      void win.webContents.executeJavaScript('window.__focusNormalAddr?.()', true).catch(() => {})
    } else if (key === 'c' && input.shift && !input.alt) {
      const current = view.webContents.getURL()
      if (current) {
        event.preventDefault()
        copyTextInBackground(current)
      }
    } else if (key === 'n' && !input.shift && !input.alt) {
      event.preventDefault()
      createNormalBrowserWindow()
    } else if (key === 'w' && !input.shift && !input.alt) {
      event.preventDefault()
      win.close()
    } else if (key === 'r' && !input.alt) {
      event.preventDefault()
      if (input.shift) view.webContents.reloadIgnoringCache()
      else view.webContents.reload()
    }
  }

  win.webContents.on('before-input-event', handleShortcut)
  view.webContents.on('before-input-event', handleShortcut)

  // Toolbar IPC via hash/navigation-safe channel using custom `nitorel-normal:` intercept on will-navigate
  win.webContents.on('will-navigate', (event, navUrl) => {
    if (!navUrl.startsWith('nitorel-normal://')) return
    event.preventDefault()
    try {
      const u = new URL(navUrl)
      const action = u.hostname
      const val = u.searchParams.get('v') ?? ''
      if (action === 'navigate') {
        const engine = getUserConfig().settings?.search_engine || 'google'
        const target = resolveIncognitoAddress(val, engine)
        if (target) void view.webContents.loadURL(target)
      } else if (action === 'back') {
        if (view.webContents.navigationHistory.canGoBack()) {
          view.webContents.navigationHistory.goBack()
        }
      } else if (action === 'forward') {
        if (view.webContents.navigationHistory.canGoForward()) {
          view.webContents.navigationHistory.goForward()
        }
      } else if (action === 'reload') {
        view.webContents.reload()
      } else if (action === 'copy') {
        const cur = view.webContents.getURL() || val
        if (cur) copyTextInBackground(cur)
      } else if (action === 'open-in-main') {
        const cur = view.webContents.getURL() || val
        const mainWin = getMainWindow()
        if (cur && /^https?:\/\//i.test(cur) && mainWin && !mainWin.isDestroyed()) {
          IPC_EVENTS_MAIN.newWindowRequest.sendToWebContents(mainWin.webContents, {
            url: cur,
            disposition: 'foreground-tab',
            webContentsId: mainWin.webContents.id
          })
          mainWin.focus()
        }
      } else if (action === 'new-window') {
        createNormalBrowserWindow()
      }
    } catch {
      // ignore malformed toolbar command
    }
  })

  const safeStart = /^https?:\/\//i.test(initialUrl) ? initialUrl : 'https://www.google.com/'
  const toolbarHtml = buildToolbarHtml(safeStart).replace(
    'window.nitorelNormalWin?.send(ch, arg)',
    "`nitorel-normal://${ch}?v=${encodeURIComponent(arg ?? '')}` && (location.href = `nitorel-normal://${ch}?v=${encodeURIComponent(arg ?? '')}`)"
  )
  void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(toolbarHtml)}`)
  void view.webContents.loadURL(safeStart)

  normalWindows.set(win.id, { win, view })
  win.on('closed', () => {
    normalWindows.delete(win.id)
    try {
      if (!view.webContents.isDestroyed()) {
        ;(view.webContents as unknown as { destroy?: () => void }).destroy?.()
      }
    } catch {
      // ignore cleanup errors
    }
  })

  return win
}
