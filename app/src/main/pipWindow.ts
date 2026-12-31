import { BrowserWindow, screen } from 'electron'
import { pickLang } from '@deta/utils/i18n'
import { appIcon } from './appIcon'
import { getMainWindow } from './mainWindow'
import type { WCView } from './viewManager'

export const PIP_TOOLBAR_HEIGHT = 34
export const PIP_DEFAULT_WIDTH = 480
export const PIP_DEFAULT_HEIGHT = 310
export const PIP_MIN_WIDTH = 300
export const PIP_MIN_HEIGHT = 200

export type PipToolbarAction =
  | 'restore'
  | 'close'
  | 'toggle-pin'
  | 'toggle-mute'
  | 'toggle-video-focus'
  | 'reload'

export interface PipEligibilityInput {
  url: string
  isOverlay?: boolean
  isLocalDocument?: boolean
  isDestroyed?: boolean
}

export interface PipBounds {
  x: number
  y: number
  width: number
  height: number
}

export function canViewEnterPip(input: PipEligibilityInput): boolean {
  if (input.isDestroyed || input.isOverlay || input.isLocalDocument) return false
  return /^https?:\/\//i.test((input.url || '').trim())
}

export function clampPipWindowBounds(
  requested: Partial<PipBounds> | null | undefined,
  workArea: PipBounds
): PipBounds {
  const maxW = Math.max(PIP_MIN_WIDTH, workArea.width - 24)
  const maxH = Math.max(PIP_MIN_HEIGHT, workArea.height - 24)
  const width = Math.max(
    PIP_MIN_WIDTH,
    Math.min(maxW, Math.round(requested?.width ?? PIP_DEFAULT_WIDTH))
  )
  const height = Math.max(
    PIP_MIN_HEIGHT,
    Math.min(maxH, Math.round(requested?.height ?? PIP_DEFAULT_HEIGHT))
  )
  const defaultX = workArea.x + Math.max(12, workArea.width - width - 24)
  const defaultY = workArea.y + Math.max(12, workArea.height - height - 24)
  const rawX =
    typeof requested?.x === 'number' && Number.isFinite(requested.x) ? requested.x : defaultX
  const rawY =
    typeof requested?.y === 'number' && Number.isFinite(requested.y) ? requested.y : defaultY
  const x = Math.max(workArea.x, Math.min(workArea.x + workArea.width - width, Math.round(rawX)))
  const y = Math.max(workArea.y, Math.min(workArea.y + workArea.height - height, Math.round(rawY)))
  return { x, y, width, height }
}

export function parsePipToolbarCommand(rawUrl: string): { action: PipToolbarAction } | null {
  if (typeof rawUrl !== 'string' || !rawUrl.startsWith('nitorel-pip://')) return null
  try {
    const parsed = new URL(rawUrl)
    const host = parsed.hostname as PipToolbarAction
    if (
      host === 'restore' ||
      host === 'close' ||
      host === 'toggle-pin' ||
      host === 'toggle-mute' ||
      host === 'toggle-video-focus' ||
      host === 'reload'
    ) {
      return { action: host }
    }
    return null
  } catch {
    return null
  }
}

export const PIP_VIDEO_FOCUS_STYLE_ID = 'nitorel-pip-video-focus-style'

const APPLY_VIDEO_FOCUS_SCRIPT = `(() => {
  try {
    const videos = Array.from(document.querySelectorAll('video')).filter((v) => v.readyState >= 1 || v.videoWidth > 0);
    if (videos.length === 0) return false;
    const playing = videos.find((v) => !v.paused && !v.ended);
    const target = playing || videos.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
    if (!target) return false;
    document.querySelectorAll('[data-nitorel-pip-target]').forEach((el) => el.removeAttribute('data-nitorel-pip-target'));
    target.setAttribute('data-nitorel-pip-target', '1');
    let style = document.getElementById(${JSON.stringify(PIP_VIDEO_FOCUS_STYLE_ID)});
    if (!style) {
      style = document.createElement('style');
      style.id = ${JSON.stringify(PIP_VIDEO_FOCUS_STYLE_ID)};
      document.head.appendChild(style);
    }
    style.textContent = \`
      html, body { overflow: hidden !important; background: #000 !important; }
      video[data-nitorel-pip-target="1"] {
        position: fixed !important;
        inset: 0 !important;
        width: 100vw !important;
        height: 100vh !important;
        max-width: 100vw !important;
        max-height: 100vh !important;
        object-fit: contain !important;
        background: #000 !important;
        z-index: 2147483646 !important;
        visibility: visible !important;
        opacity: 1 !important;
      }
    \`;
    return true;
  } catch {
    return false;
  }
})()`

const CLEAR_VIDEO_FOCUS_SCRIPT = `(() => {
  try {
    const style = document.getElementById(${JSON.stringify(PIP_VIDEO_FOCUS_STYLE_ID)});
    if (style) style.remove();
    document.querySelectorAll('[data-nitorel-pip-target]').forEach((el) => el.removeAttribute('data-nitorel-pip-target'));
  } catch {}
})()`

const DETECT_VIDEO_SCRIPT = `(() => {
  try {
    return Array.from(document.querySelectorAll('video')).some((v) => v.readyState >= 1 || v.videoWidth > 0 || !v.paused);
  } catch {
    return false;
  }
})()`

function buildPipToolbarHtml(initialTitle: string): string {
  const safeTitle = JSON.stringify(
    initialTitle || pickLang('Küçük Pencere (PiP)', 'Picture-in-Picture (PiP)')
  )
  const htmlLang = pickLang('tr', 'en')
  const videoTitle = pickLang('Yalnızca videoya odaklan', 'Focus video only')
  const muteTitle = pickLang('Sesi aç/kapat', 'Mute/unmute audio')
  const soundLabel = pickLang('Ses', 'Sound')
  const mutedLabel = pickLang('Sessiz', 'Muted')
  const pinTitle = pickLang('Her zaman üstte tut', 'Keep always on top')
  const pinLabel = pickLang('Üstte', 'On Top')
  const reloadTitle = pickLang('Yenile', 'Reload')
  const restoreTitle = pickLang('Sekmeye geri döndür', 'Return to tab')
  const restoreLabel = pickLang('Sekmeye Dön ↗', 'Back to Tab ↗')
  const closeTitle = pickLang('Kapat ve sekmeye dön', 'Close and return to tab')
  return `<!doctype html>
<html lang="${htmlLang}">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';" />
  <title>Nitorel Surf PiP</title>
  <style>
    :root { color-scheme: light dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      height: ${PIP_TOOLBAR_HEIGHT}px;
      padding: 0 8px;
      display: flex;
      align-items: center;
      gap: 5px;
      background: light-dark(#fbf6ec, #1b1712);
      color: light-dark(#1b1712, #f4eee3);
      border-bottom: 1px solid light-dark(rgba(27,23,18,0.14), rgba(244,238,227,0.14));
      font-family: Inter, system-ui, sans-serif;
      font-size: 12px;
      user-select: none;
      -webkit-app-region: drag;
    }
    .pill {
      flex-shrink: 0;
      padding: 1px 6px;
      border-radius: 999px;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.02em;
      background: light-dark(rgba(201,133,62,0.2), rgba(201,133,62,0.3));
      color: light-dark(#8b4f12, #f4c892);
    }
    .title {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-weight: 600;
    }
    .actions {
      display: flex;
      align-items: center;
      gap: 3px;
      flex-shrink: 0;
      -webkit-app-region: no-drag;
    }
    button {
      height: 24px;
      min-width: 24px;
      padding: 0 6px;
      border: 1px solid light-dark(rgba(27,23,18,0.14), rgba(244,238,227,0.16));
      border-radius: 6px;
      background: transparent;
      color: inherit;
      font: inherit;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      white-space: nowrap;
    }
    button:hover {
      background: light-dark(rgba(27,23,18,0.08), rgba(255,255,255,0.1));
    }
    button.active {
      background: light-dark(rgba(201,133,62,0.22), rgba(201,133,62,0.32));
      border-color: light-dark(#c9853e, #e09b52);
      color: light-dark(#7d450d, #f8d4a6);
    }
    button.hidden {
      display: none;
    }
  </style>
</head>
<body>
  <span class="pill">PiP</span>
  <span id="title" class="title"></span>
  <div class="actions">
    <button id="video" class="hidden" title="${videoTitle}">Video</button>
    <button id="mute" title="${muteTitle}">${soundLabel}</button>
    <button id="pin" class="active" title="${pinTitle}">${pinLabel}</button>
    <button id="reload" title="${reloadTitle}">↻</button>
    <button id="restore" title="${restoreTitle}">${restoreLabel}</button>
    <button id="close" title="${closeTitle}">×</button>
  </div>
  <script>
    const titleEl = document.getElementById('title');
    const videoBtn = document.getElementById('video');
    const muteBtn = document.getElementById('mute');
    const pinBtn = document.getElementById('pin');
    titleEl.textContent = ${safeTitle};
    const send = (action) => { location.href = 'nitorel-pip://' + action; };
    videoBtn.onclick = () => send('toggle-video-focus');
    muteBtn.onclick = () => send('toggle-mute');
    pinBtn.onclick = () => send('toggle-pin');
    document.getElementById('reload').onclick = () => send('reload');
    document.getElementById('restore').onclick = () => send('restore');
    document.getElementById('close').onclick = () => send('close');
    window.__setPipToolbarState = (state) => {
      if (state.title) titleEl.textContent = state.title;
      if (typeof state.alwaysOnTop === 'boolean') {
        pinBtn.classList.toggle('active', state.alwaysOnTop);
      }
      if (typeof state.muted === 'boolean') {
        muteBtn.classList.toggle('active', state.muted);
        muteBtn.textContent = state.muted ? ${JSON.stringify(mutedLabel)} : ${JSON.stringify(soundLabel)};
      }
      if (typeof state.hasVideo === 'boolean') {
        videoBtn.classList.toggle('hidden', !state.hasVideo);
      }
      if (typeof state.videoFocused === 'boolean') {
        videoBtn.classList.toggle('active', state.videoFocused);
      }
    };
  </script>
</body>
</html>`
}

interface ActivePipSession {
  win: BrowserWindow
  view: WCView
  alwaysOnTop: boolean
  videoFocused: boolean
  hasVideo: boolean
  cleanupListeners: () => void
}

let activePip: ActivePipSession | null = null
let lastPipBounds: Partial<PipBounds> | null = null

function notifyRendererPipState(viewId: string | null): void {
  const mainWin = getMainWindow()
  if (mainWin && !mainWin.isDestroyed() && !mainWin.webContents.isDestroyed()) {
    mainWin.webContents.send('pip:state-changed', { viewId })
  }
}

function pushToolbarState(session: ActivePipSession): void {
  if (session.win.isDestroyed() || session.win.webContents.isDestroyed()) return
  const wc = session.view.wcv.webContents
  const payload = {
    title: !wc.isDestroyed() ? wc.getTitle() || wc.getURL() || 'PiP' : 'PiP',
    alwaysOnTop: session.alwaysOnTop,
    muted: !wc.isDestroyed() ? wc.isAudioMuted() : false,
    hasVideo: session.hasVideo,
    videoFocused: session.videoFocused
  }
  void session.win.webContents
    .executeJavaScript(`window.__setPipToolbarState?.(${JSON.stringify(payload)})`, true)
    .catch(() => {})
}

export function getPipViewId(): string | null {
  return activePip?.view.id ?? null
}

export function focusPipWindow(): boolean {
  if (!activePip || activePip.win.isDestroyed()) return false
  if (activePip.win.isMinimized()) activePip.win.restore()
  activePip.win.show()
  activePip.win.focus()
  return true
}

export function restorePipView(opts?: { focusMain?: boolean; viewDestroyed?: boolean }): boolean {
  const current = activePip
  if (!current) return false
  activePip = null

  const { win, view, videoFocused, cleanupListeners } = current
  cleanupListeners()

  if (!win.isDestroyed()) {
    try {
      const b = win.getBounds()
      lastPipBounds = { x: b.x, y: b.y, width: b.width, height: b.height }
    } catch {
      // ignore
    }
    try {
      win.contentView.removeChildView(view.wcv)
    } catch {
      // ignore if already removed
    }
  }

  if (videoFocused && !opts?.viewDestroyed && !view.wcv.webContents.isDestroyed()) {
    void view.wcv.webContents.executeJavaScript(CLEAR_VIDEO_FOCUS_SCRIPT, true).catch(() => {})
  }

  if (!opts?.viewDestroyed) {
    view.manager.reattachFromPip(view, opts?.focusMain === true)
  } else {
    view.inPip = false
  }

  if (!win.isDestroyed()) {
    win.destroy()
  }

  if (opts?.focusMain) {
    const mainWin = getMainWindow()
    if (mainWin && !mainWin.isDestroyed()) {
      if (mainWin.isMinimized()) mainWin.restore()
      mainWin.focus()
    }
  }

  notifyRendererPipState(null)
  return true
}

export function handlePipViewDestroyed(viewId: string): void {
  if (activePip?.view.id === viewId) {
    restorePipView({ viewDestroyed: true })
  }
}

export async function togglePipForView(
  view: WCView,
  opts?: { action?: 'toggle' | 'focus' | 'restore'; videoFocus?: boolean }
): Promise<{ active: boolean; viewId: string | null }> {
  const action = opts?.action ?? 'toggle'

  if (action === 'restore') {
    if (activePip) restorePipView({ focusMain: true })
    return { active: false, viewId: null }
  }

  if (action === 'focus') {
    const focused = focusPipWindow()
    return { active: focused, viewId: getPipViewId() }
  }

  if (activePip?.view.id === view.id) {
    restorePipView({ focusMain: true })
    return { active: false, viewId: null }
  }

  const wc = view.wcv.webContents
  if (
    !canViewEnterPip({
      url: wc.isDestroyed() ? '' : wc.getURL(),
      isOverlay: view.isOverlay,
      isLocalDocument: view.isLocalDocument,
      isDestroyed: wc.isDestroyed()
    })
  ) {
    return { active: false, viewId: getPipViewId() }
  }

  // Restore any previous PiP view back to its tab first.
  if (activePip) {
    restorePipView({ focusMain: false })
  }

  const mainWin = getMainWindow()
  const display =
    mainWin && !mainWin.isDestroyed()
      ? screen.getDisplayMatching(mainWin.getBounds())
      : screen.getPrimaryDisplay()
  const initialBounds = clampPipWindowBounds(lastPipBounds, display.workArea)
  const initialTitle =
    wc.getTitle() || wc.getURL() || pickLang('Küçük Pencere (PiP)', 'Picture-in-Picture (PiP)')

  view.manager.detachForPip(view)

  const win = new BrowserWindow({
    x: initialBounds.x,
    y: initialBounds.y,
    width: initialBounds.width,
    height: initialBounds.height,
    minWidth: PIP_MIN_WIDTH,
    minHeight: PIP_MIN_HEIGHT,
    title: `${initialTitle} — Picture-in-Picture`,
    alwaysOnTop: true,
    autoHideMenuBar: true,
    maximizable: false,
    backgroundColor: '#1b1712',
    ...(process.platform === 'linux' ? { icon: appIcon } : {}),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      preload: undefined
    }
  })

  if (process.platform === 'darwin') {
    win.setAlwaysOnTop(true, 'floating')
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  } else {
    win.setAlwaysOnTop(true, 'screen-saver')
  }

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  const syncBounds = () => {
    if (win.isDestroyed() || wc.isDestroyed()) return
    const [w, h] = win.getContentSize()
    view.wcv.setBounds({
      x: 0,
      y: PIP_TOOLBAR_HEIGHT,
      width: Math.max(0, w),
      height: Math.max(0, h - PIP_TOOLBAR_HEIGHT)
    })
  }

  win.contentView.addChildView(view.wcv)
  syncBounds()

  const onTitleUpdated = () => {
    if (!activePip || activePip.view.id !== view.id) return
    if (!win.isDestroyed() && !wc.isDestroyed()) {
      const t = wc.getTitle() || wc.getURL() || 'PiP'
      win.setTitle(`${t} — Picture-in-Picture`)
    }
    pushToolbarState(activePip)
  }

  const onAudioOrNav = () => {
    if (!activePip || activePip.view.id !== view.id) return
    pushToolbarState(activePip)
  }

  wc.on('page-title-updated', onTitleUpdated)
  wc.on('did-navigate', onAudioOrNav)
  wc.on('media-started-playing', onAudioOrNav)
  wc.on('media-paused', onAudioOrNav)

  const session: ActivePipSession = {
    win,
    view,
    alwaysOnTop: true,
    videoFocused: false,
    hasVideo: false,
    cleanupListeners: () => {
      if (!wc.isDestroyed()) {
        wc.removeListener('page-title-updated', onTitleUpdated)
        wc.removeListener('did-navigate', onAudioOrNav)
        wc.removeListener('media-started-playing', onAudioOrNav)
        wc.removeListener('media-paused', onAudioOrNav)
      }
    }
  }
  activePip = session

  win.on('resize', syncBounds)
  win.on('move', () => {
    if (!win.isDestroyed()) {
      const b = win.getBounds()
      lastPipBounds = { x: b.x, y: b.y, width: b.width, height: b.height }
    }
  })

  win.webContents.on('will-navigate', (event, navUrl) => {
    event.preventDefault()
    const cmd = parsePipToolbarCommand(navUrl)
    if (!cmd || activePip !== session) return
    if (cmd.action === 'restore' || cmd.action === 'close') {
      restorePipView({ focusMain: cmd.action === 'restore' })
    } else if (cmd.action === 'toggle-pin') {
      session.alwaysOnTop = !session.alwaysOnTop
      if (!win.isDestroyed()) {
        win.setAlwaysOnTop(
          session.alwaysOnTop,
          process.platform === 'darwin' ? 'floating' : 'screen-saver'
        )
      }
      pushToolbarState(session)
    } else if (cmd.action === 'toggle-mute') {
      if (!wc.isDestroyed()) {
        wc.setAudioMuted(!wc.isAudioMuted())
      }
      pushToolbarState(session)
    } else if (cmd.action === 'reload') {
      if (!wc.isDestroyed()) wc.reload()
    } else if (cmd.action === 'toggle-video-focus') {
      if (wc.isDestroyed()) return
      if (session.videoFocused) {
        session.videoFocused = false
        void wc.executeJavaScript(CLEAR_VIDEO_FOCUS_SCRIPT, true).catch(() => {})
        pushToolbarState(session)
      } else {
        void wc
          .executeJavaScript(APPLY_VIDEO_FOCUS_SCRIPT, true)
          .then((applied) => {
            if (activePip !== session) return
            session.videoFocused = Boolean(applied)
            pushToolbarState(session)
          })
          .catch(() => {})
      }
    }
  })

  win.on('close', (event) => {
    if (activePip === session) {
      event.preventDefault()
      restorePipView({ focusMain: false })
    }
  })

  const toolbarHtml = buildPipToolbarHtml(initialTitle)
  win.webContents.once('did-finish-load', () => {
    if (activePip === session) pushToolbarState(session)
  })
  void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(toolbarHtml)}`)

  try {
    const hasVideo = Boolean(await wc.executeJavaScript(DETECT_VIDEO_SCRIPT, true))
    if (activePip === session) {
      session.hasVideo = hasVideo
      if (hasVideo && opts?.videoFocus) {
        const applied = Boolean(await wc.executeJavaScript(APPLY_VIDEO_FOCUS_SCRIPT, true))
        if (activePip === session) session.videoFocused = applied
      }
      pushToolbarState(session)
    }
  } catch {
    // ignore video probe failures on restricted pages
  }

  notifyRendererPipState(view.id)
  return { active: true, viewId: view.id }
}
