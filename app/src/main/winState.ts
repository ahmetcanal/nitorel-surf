import { BrowserWindow, app } from 'electron'

import { useDebounce } from '@deta/utils/system'
import { getConfig, setConfig } from './config'

export interface State {
  /**
   * The current window width
   */
  width: number

  /**
   * The current window height
   */
  height: number

  /**
   * The current window x position
   */
  x?: number

  /**
   * The current window y position
   */
  y?: number

  /**
   * Indicates if the window is maximized
   */
  isMaximized?: boolean

  /**
   * Indicates if the window is in fullscreen
   */
  isFullScreen?: boolean
}

export type Options = {
  storePath: string
  storeName: string
  debounce: number
  saveImmediately: boolean
}

export class WindowState {
  opts: Options
  state: State
  win?: BrowserWindow
  private onBoundsChange?: () => void
  private onClose?: () => void
  private onClosed?: () => void

  constructor(opts: Partial<Options>, defaultState?: Partial<State>) {
    const defaultOptions = {
      storePath: app.getPath('userData'),
      storeName: 'winState.json',
      debounce: 500,
      saveImmediately: false
    }

    this.opts = Object.assign({}, defaultOptions, opts)
    this.state = this.getState(defaultState)
  }

  getState(defaultState: Partial<State> = {}) {
    const stored = getConfig<State>(this.opts.storePath, this.opts.storeName)
    return Object.assign(defaultState, stored) as State
  }

  saveState() {
    setConfig(this.opts.storePath, this.state, this.opts.storeName)
  }

  manage(win: BrowserWindow) {
    if (this.win) this.unmanage()
    this.win = win
    this.onBoundsChange = useDebounce(() => this.changeHandler(), this.opts.debounce)
    this.onClose = () => this.unmanage()
    this.onClosed = () => this.saveState()

    this.win.on('resize', this.onBoundsChange)
    this.win.on('move', this.onBoundsChange)
    this.win.on('close', this.onClose)
    this.win.on('closed', this.onClosed)
  }

  unmanage() {
    if (this.win) {
      if (this.onBoundsChange) {
        this.win.removeListener('resize', this.onBoundsChange)
        this.win.removeListener('move', this.onBoundsChange)
      }
      if (this.onClose) this.win.removeListener('close', this.onClose)
      if (this.onClosed) this.win.removeListener('closed', this.onClosed)
      this.onBoundsChange = undefined
      this.onClose = undefined
      this.onClosed = undefined
      this.win = undefined
    }
  }

  changeHandler() {
    try {
      // A debounced handler can fire after the window closed; that is the only
      // expected failure, so check for it explicitly instead of swallowing all errors.
      if (!this.win || this.win.isDestroyed()) return

      const winBounds = this.win.getBounds()

      if (this.isNormal()) {
        this.state.x = winBounds.x
        this.state.y = winBounds.y
        this.state.width = winBounds.width
        this.state.height = winBounds.height
      }

      this.state.isMaximized = this.win.isMaximized()
      this.state.isFullScreen = this.win.isFullScreen()

      if (this.opts.saveImmediately) {
        this.saveState()
      }
    } catch (err) {
      // Runs inside a debounced timer callback: log visibly without crashing the
      // main process with an uncaughtException.
      console.error('[winState] failed to record window state', err)
    }
  }

  isNormal() {
    return !this.win?.isMaximized() && !this.win?.isMinimized() && !this.win?.isFullScreen()
  }
}
