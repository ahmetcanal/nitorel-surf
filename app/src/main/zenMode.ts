import type { BrowserWindow, Event, Input } from 'electron'
import { IPC_EVENTS_MAIN } from '@deta/services/ipc'
import { zenKeyAction } from './zenModePolicy'

// Native window state is the source of truth; never persist Zen mode.
const states = new WeakMap<BrowserWindow, { wasFullScreen: boolean }>()

function notify(win: BrowserWindow, active: boolean) {
  if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
    IPC_EVENTS_MAIN.zenModeChanged.sendToWebContents(win.webContents, active)
  }
}

export function setZenMode(win: BrowserWindow, active: boolean): void {
  if (win.isDestroyed()) return
  const previous = states.get(win)
  if (active === Boolean(previous)) {
    // Idempotent exit also repairs a stale renderer state.
    if (!active) notify(win, false)
    return
  }
  if (active) {
    states.set(win, { wasFullScreen: win.isFullScreen() })
    try {
      if (!win.isFullScreen()) win.setFullScreen(true)
      notify(win, true)
    } catch (error) {
      states.delete(win)
      console.warn('[zen] fullscreen entry failed', error)
      notify(win, false)
    }
  } else if (previous) {
    states.delete(win)
    try {
      // Wayland fullscreen acknowledgement can lag. Request the original state
      // even if isFullScreen() currently reports that state.
      win.setFullScreen(previous.wasFullScreen)
    } catch (error) {
      console.warn('[zen] fullscreen restoration failed', error)
    } finally {
      notify(win, false)
    }
  }
}

export function toggleZenMode(win: BrowserWindow): void {
  setZenMode(win, !states.has(win))
}

export function handleZenInput(win: BrowserWindow, event: Event, input: Input): boolean {
  const action = zenKeyAction(input, states.has(win))
  if (!action) return false
  event.preventDefault()
  console.info('[zen] keyboard action:', action)
  if (action === 'toggle') toggleZenMode(win)
  else if (action === 'exit') setZenMode(win, false)
  return true
}

export function setupZenMode(win: BrowserWindow): void {
  win.webContents.on('before-input-event', (event, input) => handleZenInput(win, event, input))
  // Window manager/native fullscreen exit must also restore the browser chrome.
  win.on('leave-full-screen', () => {
    if (!states.has(win)) return
    states.delete(win)
    notify(win, false)
  })
  win.webContents.on('did-finish-load', () => notify(win, states.has(win)))
}
