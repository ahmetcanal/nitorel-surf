import {
  isDev,
  createDummyPromise,
  useLogScope,
  type ScopedLogger,
  type DummyPromise
} from '@deta/utils'
import { useViewManager, type ViewManager } from './viewManager.svelte'
import { useConfig } from '../config'
import {
  WebContentsViewActionType,
  WebContentsViewEventType,
  type Fn,
  type WebContentsViewActionOutputs,
  type WebContentsViewEvent
} from '@deta/types'

export class Overlay {
  id: string
  window: Window
  bounds: Electron.Rectangle | null
  dismissOnWindowClick = true
  preserveMainFocus = false
  onDismiss: (() => void) | null = null

  private log: ScopedLogger
  private manager: OverlayManager
  private unsubs: Fn[] = []
  private windowClickAttached = false
  private attachClickTimer: ReturnType<typeof setTimeout> | null = null
  private readonly onWindowClick = (event: MouseEvent) => this.handleClickOutside(event)

  domReady: DummyPromise<void> | null = null

  constructor(
    manager: OverlayManager,
    data: { id: string; window: Window; bounds?: Electron.Rectangle }
  ) {
    this.log = useLogScope('Overlay')
    this.manager = manager
    this.id = data.id
    this.window = data.window
    this.bounds = data.bounds || null
  }

  async waitForWrapperElement(timeoutMs = 1500): Promise<HTMLElement | null> {
    const getTarget = () => {
      try {
        if (this.window.closed) return null
        const doc = this.window.document
        if (!doc) return null
        return doc.getElementById('wcv-overlay-content')
      } catch {
        return null
      }
    }

    const existing = getTarget()
    if (existing) return existing

    return new Promise((resolve) => {
      const deadline = Date.now() + timeoutMs
      let settled = false
      const finish = (el: HTMLElement | null) => {
        if (settled) return
        settled = true
        clearInterval(interval)
        resolve(el)
      }
      const check = () => {
        if (this.window.closed) {
          finish(null)
          return
        }
        const el = getTarget()
        if (el) {
          finish(el)
          return
        }
        if (Date.now() >= deadline) {
          finish(this.wrapperElement)
        }
      }
      const interval = setInterval(check, 16)
      try {
        this.window.addEventListener('DOMContentLoaded', check, { once: true })
        this.window.addEventListener('load', check, { once: true })
      } catch {
        // Ignore cross-lifecycle listener errors; polling handles readiness.
      }
      check()
    })
  }

  async init(opts?: { hidden?: boolean }) {
    this.log.debug(`Initializing overlay with ID: ${this.id}`, this)

    this.domReady = createDummyPromise()
    this.attachListeners()

    if (this.bounds) {
      await this.saveBounds(this.bounds)
    }

    if (!opts?.hidden) {
      await this.activate({ preserveMainFocus: this.preserveMainFocus })
      this.armWindowClickDismiss()
    }

    await this.waitForWrapperElement()
  }

  get wrapperElement(): HTMLElement | null {
    return this.window.document.getElementById('wcv-overlay-content') || this.window.document.body
  }

  armWindowClickDismiss() {
    if (this.attachClickTimer) {
      clearTimeout(this.attachClickTimer)
      this.attachClickTimer = null
    }
    if (this.windowClickAttached) {
      window.removeEventListener('click', this.onWindowClick)
      this.windowClickAttached = false
    }
    if (!this.dismissOnWindowClick) return
    // Defer listener attachment past the click event that triggered opening this overlay.
    this.attachClickTimer = setTimeout(() => {
      this.attachClickTimer = null
      if (!this.dismissOnWindowClick || this.windowClickAttached) return
      window.addEventListener('click', this.onWindowClick, { passive: true })
      this.windowClickAttached = true
    }, 0)
  }

  handleClickOutside(event: MouseEvent) {
    const target = event.target as HTMLElement | null
    if (target?.closest?.('.ignore-click-outside')) return
    if (this.dismissOnWindowClick) {
      const dismissCb = this.onDismiss
      this.onDismiss = null
      void this.manager.destroy(this.id)
      dismissCb?.()
    }
  }

  attachListeners() {
    const unsubWebContentsEvents = window.preloadEvents.onWebContentsViewEvent(
      (event: WebContentsViewEvent) => {
        // only handle events for our own view
        if (event.viewId !== this.id) {
          return
        }

        this.log.debug(`Received WebContentsViewEvent for overlay ${this.id}`, event)

        if (event.type === WebContentsViewEventType.DOM_READY) {
          this.domReady?.resolve()
        }
      }
    )

    this.unsubs.push(unsubWebContentsEvents)
  }

  async saveBounds(bounds: Electron.Rectangle) {
    this.bounds = bounds
    ;(await window.api.webContentsViewAction(this.id, WebContentsViewActionType.SET_BOUNDS, {
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height
    })) as Promise<WebContentsViewActionOutputs[WebContentsViewActionType.SET_BOUNDS]>
  }

  async activate(opts?: { preserveMainFocus?: boolean }) {
    return (await window.api.webContentsViewAction(
      this.id,
      WebContentsViewActionType.ACTIVATE,
      opts?.preserveMainFocus ? { preserveMainFocus: true } : undefined
    )) as Promise<WebContentsViewActionOutputs[WebContentsViewActionType.ACTIVATE]>
  }

  async focus() {
    return (await window.api.webContentsViewAction(
      this.id,
      WebContentsViewActionType.FOCUS,
      {}
    )) as Promise<WebContentsViewActionOutputs[WebContentsViewActionType.FOCUS]>
  }

  async hide() {
    return (await window.api.webContentsViewAction(
      this.id,
      WebContentsViewActionType.HIDE,
      {}
    )) as Promise<WebContentsViewActionOutputs[WebContentsViewActionType.HIDE]>
  }

  async openDevTools() {
    return (await window.api.webContentsViewAction(
      this.id,
      WebContentsViewActionType.OPEN_DEV_TOOLS,
      {}
    )) as Promise<WebContentsViewActionOutputs[WebContentsViewActionType.OPEN_DEV_TOOLS]>
  }

  destroy() {
    this.unsubs.forEach((unsub) => unsub())
    this.unsubs = []
    this.onDismiss = null

    if (this.attachClickTimer) {
      clearTimeout(this.attachClickTimer)
      this.attachClickTimer = null
    }
    if (this.windowClickAttached) {
      window.removeEventListener('click', this.onWindowClick)
      this.windowClickAttached = false
    }

    return window.api.webContentsViewAction(
      this.id,
      WebContentsViewActionType.DESTROY,
      {}
    ) as Promise<WebContentsViewActionOutputs[WebContentsViewActionType.DESTROY]>
  }
}

export class OverlayManager {
  private static self: OverlayManager | null = null

  private log: ScopedLogger
  viewManager: ViewManager

  overlays: Map<string, Overlay> = new Map() // Maps overlay IDs to overlay instances
  private overlayPool: Overlay[] = [] // Pool of pre-created overlays
  private readonly poolSize = 1 // Number of overlays to pre-create
  private poolEnabled = true
  private configUnsub: Fn | null = null

  constructor() {
    this.log = useLogScope('OverlayManager')
    this.viewManager = useViewManager()

    if (isDev) {
      // @ts-ignore
      window.overlayManager = this
    }

    const config = useConfig()
    this.poolEnabled = config.settingsValue.memory_saver !== true

    let previousMemorySaver: boolean | undefined
    this.configUnsub = config.settings.subscribe((settings) => {
      const memorySaver = settings.memory_saver === true
      if (previousMemorySaver === memorySaver) return
      previousMemorySaver = memorySaver
      this.setPoolEnabled(!memorySaver)
    })

    if (this.poolEnabled) {
      this.log.debug(`Initializing overlay pool with ${this.poolSize} overlays`)
      void this.refillPool()
    }
  }

  setPoolEnabled(enabled: boolean) {
    this.poolEnabled = enabled
    if (!enabled) {
      const idle = this.overlayPool.splice(0)
      for (const overlay of idle) {
        void overlay.destroy()
      }
      return
    }
    void this.refillPool()
  }

  private async refillPool() {
    if (!this.poolEnabled) return
    this.log.debug('Refilling overlay pool')
    const needed = this.poolSize - this.overlayPool.length

    if (needed <= 0) return

    for (let i = 0; i < needed; i++) {
      if (!this.poolEnabled) return
      const overlay = await this.createOverlay({ hidden: true })
      if (!this.poolEnabled) {
        void overlay.destroy()
        return
      }
      this.overlayPool.push(overlay)
    }
  }

  private async createOverlay(opts?: {
    bounds?: Electron.Rectangle
    hidden?: boolean
    dismissOnWindowClick?: boolean
    preserveMainFocus?: boolean
    onDismiss?: () => void
  }) {
    const overlayId = `overlay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    const features = opts?.preserveMainFocus
      ? `componentId=${overlayId},preserveFocus=1`
      : `componentId=${overlayId}`

    const overlayWindow = window.open(
      `surf-internal://Core/Overlay/overlay.html?overlayId=${encodeURIComponent(overlayId)}`,
      `portal_${overlayId}`,
      features
    ) as Window | null

    if (!overlayWindow) {
      throw new Error('Failed to create overlay web contents')
    }

    this.log.debug(`Creating overlay with ID: ${overlayId}`, overlayWindow)

    const overlay = new Overlay(this, {
      id: overlayId,
      window: overlayWindow,
      bounds: opts?.bounds
    })

    overlay.dismissOnWindowClick = opts?.dismissOnWindowClick ?? true
    overlay.preserveMainFocus = Boolean(opts?.preserveMainFocus)
    overlay.onDismiss = opts?.onDismiss ?? null
    await overlay.init({ hidden: opts?.hidden })

    return overlay
  }

  async create(opts?: {
    bounds?: Electron.Rectangle
    dismissOnWindowClick?: boolean
    preserveMainFocus?: boolean
    onDismiss?: () => void
  }) {
    // Try to get an overlay from the pool
    const pooledOverlay = this.overlayPool.pop()
    if (pooledOverlay) {
      this.log.debug('Reusing overlay from pool', pooledOverlay)

      if (opts?.bounds) {
        await pooledOverlay.saveBounds(opts.bounds)
      }

      pooledOverlay.dismissOnWindowClick = opts?.dismissOnWindowClick ?? true
      pooledOverlay.preserveMainFocus = Boolean(opts?.preserveMainFocus)
      pooledOverlay.onDismiss = opts?.onDismiss ?? null
      await pooledOverlay.activate({ preserveMainFocus: pooledOverlay.preserveMainFocus })
      pooledOverlay.armWindowClickDismiss()
      this.overlays.set(pooledOverlay.id, pooledOverlay)

      // Refill the pool asynchronously
      if (this.poolEnabled) {
        setTimeout(() => void this.refillPool(), 0)
      }

      return pooledOverlay
    }

    // If no overlay is available in the pool, create a new one
    const overlay = await this.createOverlay(opts)
    this.overlays.set(overlay.id, overlay)

    return overlay
  }

  async destroy(overlayId: string) {
    const overlay = this.overlays.get(overlayId)
    if (!overlay) {
      this.log.warn(`Overlay with ID ${overlayId} not found`)
      return
    }

    this.log.debug(`Destroying overlay with ID: ${overlayId}`, overlay)
    this.overlays.delete(overlayId)
    await overlay.destroy()
  }

  static getInstance(): OverlayManager {
    if (!OverlayManager.self) {
      OverlayManager.self = new OverlayManager()
    }
    return OverlayManager.self
  }

  // Add methods for managing overlays here
}

export const useOverlayManager = () => OverlayManager.getInstance()
