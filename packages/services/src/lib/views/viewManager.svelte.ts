import { derived, get, writable, type Readable, type Writable } from 'svelte/store'

import {
  WebContentsViewActionType,
  type WebContentsViewData,
  type WebContentsViewEvent,
  ViewLocation,
  WebContentsViewManagerActionType,
  type Fn
} from '@deta/types'
import {
  useLogScope,
  EventEmitterBase,
  generateID,
  isDev,
  parseUrlIntoCanonical
} from '@deta/utils'
import { pickLang } from '@deta/utils/i18n'
import { ConfigService, useConfig } from '../config'
import { KVStore, useKVTable } from '../kv'
import { WebContentsView, type WebContents } from './webContentsView.svelte'
import { ViewManagerEmitterNames, ViewType, type ViewManagerEmitterEvents } from './types'
import type { NewWindowRequest } from '../ipc/events'
import { ResourceManager, useResourceManager } from '../resources'
import { useMessagePortPrimary } from '../messagePort/messagePortEvents'
import { HistoryEntriesManager } from '../history'
import { WarmViewPool } from './warmViewPool'
import { ViewEventRouter } from './viewEventRouter'
import { canReclaimPreview } from './previewReclaim'

/*
 * Background warm-up (view pool, prepared new-tab/homepage views) spawns whole renderer
 * processes. Running it right at startup or right after a tab opens competed with the page
 * the user is waiting for. Wait a few seconds, then for an idle moment.
 */
const whenIdle = (fn: () => void, delay = 4000) =>
  setTimeout(() => {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(fn, { timeout: 10000 })
    else fn()
  }, delay)

export type OverlayState = {
  teletypeOpen: boolean
}

/**
 * Core service responsible for managing all web content views in the application.
 * Coordinates the creation, destruction, and activation of web views, handles
 * view overlays, and manages the visibility state of views.
 *
 * Key responsibilities:
 * - View lifecycle management (create, destroy)
 * - View activation and focus handling
 * - Overlay view management (for features like teletype)
 * - View persistence and state restoration
 * - Coordination with TabsService for browser-like functionality
 *
 * This service implements a singleton pattern and should be accessed via useViewManager().
 */
export class ViewManager extends EventEmitterBase<ViewManagerEmitterEvents> {
  log: ReturnType<typeof useLogScope>
  config: ConfigService
  kv: KVStore<WebContentsViewData>
  resourceManager: ResourceManager
  historyEntriesManager: HistoryEntriesManager
  messagePort: ReturnType<typeof useMessagePortPrimary>

  webContentsViews: Map<string, WebContents> = new Map()
  viewOverlays: Map<string, string> = new Map() // Maps a view to its overlay view if it has one
  overlayState: Writable<OverlayState>

  activeViewId: Writable<string | null>
  shouldHideViews: Readable<boolean>

  sidebarViewOpen = $state(true)
  activeSidebarView = $state() as WebContentsView | null
  secondaryViewId = $state<string | null>(null)
  extraSplitViewIds = $state<string[]>([])

  get splitViewIds(): string[] {
    return [
      ...new Set(
        [this.secondaryViewId, ...this.extraSplitViewIds].filter((id): id is string => Boolean(id))
      )
    ]
  }

  views: Writable<WebContentsView[]>

  private unsubs: Fn[] = []
  readonly viewEvents = new ViewEventRouter<WebContentsViewEvent>((error) => {
    this.log.warn('View event handler failed:', error)
  })
  private notebookPool = new WarmViewPool<WebContentsView>()
  private viewPoolWebPages = new WarmViewPool<WebContentsView>()
  private viewPoolSurfProtocol = new WarmViewPool<WebContentsView>()

  static self: ViewManager

  constructor(resourceManager?: ResourceManager) {
    super()

    this.log = useLogScope('ViewManager')
    this.config = useConfig()
    this.kv = useKVTable<WebContentsViewData>('views')
    this.resourceManager = resourceManager || useResourceManager()
    this.historyEntriesManager = new HistoryEntriesManager()
    this.messagePort = useMessagePortPrimary()

    this.overlayState = writable({
      teletypeOpen: false
    })

    this.activeViewId = writable(null)
    this.views = writable([])

    /*
        derived([this.tabsManager.activeTab], ([$activeTab]) => {
            if ($activeTab?.type === 'page') {
                const view = this.views.get($activeTab.id);
                return view ? view.id : null;
            }

            return null;
        })
        */

    this.shouldHideViews = derived([this.overlayState], ([$overlayState]) => {
      return $overlayState.teletypeOpen
    })

    this.attachListeners()
    let previousMemorySaver: boolean | undefined
    this.unsubs.push(
      this.config.settings.subscribe((settings) => {
        const memorySaver = settings.memory_saver === true
        if (previousMemorySaver === memorySaver) return
        previousMemorySaver = memorySaver

        for (const pool of [this.notebookPool, this.viewPoolWebPages, this.viewPoolSurfProtocol]) {
          pool.setEnabled(!memorySaver, (view) => view.onDestroy())
        }

        if (!memorySaver) {
          whenIdle(() => {
            this.prepareNotebookView()
            this.refillPool()
          })
        }
      })
    )

    if (isDev) {
      // @ts-ignore
      window.viewManager = this
    }
  }

  get viewsValue() {
    return get(this.views)
  }

  get webContentsViewsValue() {
    const viewsArray: WebContents[] = []
    this.webContentsViews.forEach((view) => {
      viewsArray.push(view)
    })
    return viewsArray
  }

  get shouldHideViewsValue() {
    return get(this.shouldHideViews)
  }

  get overlayStateValue() {
    return get(this.overlayState)
  }

  get activeViewIdValue() {
    return get(this.activeViewId)
  }

  private attachListeners() {
    // @ts-ignore
    const unsubscribeViewEvents = window.preloadEvents.onWebContentsViewEvent(
      (event: WebContentsViewEvent) => this.viewEvents.dispatch(event)
    )
    this.unsubs.push(unsubscribeViewEvents)
    this.unsubs.push(
      this.shouldHideViews.subscribe((shouldHide) => {
        this.log.debug('shouldHideViews changed:', shouldHide)
        if (shouldHide) {
          this.hideViews()
        } else {
          this.showViews()
        }
      })
    )

    const handleResize = () => this.handleWindowResize()
    window.addEventListener('resize', handleResize, { passive: true })
    this.unsubs.push(() => {
      window.removeEventListener('resize', handleResize)
    })

    // @ts-ignore
    // window.api.onMessagePort(({ portId, payload }) => {
    //   if (!portId) {
    //     this.log.error('Received port event without portId:', portId)
    //     return
    //   }

    //   const view = this.getViewById(portId)
    //   if (!view || !view.webContents) {
    //     this.log.error(
    //       'Received port event for non-existent portId or view without webContents:',
    //       portId
    //     )
    //     return
    //   }

    //   this.log.debug('Attaching message port to WebContentsView:', portId)
    //   view.webContents.handleMessagePortMessage(payload)
    // })
  }

  private async refillPool(type?: 'web' | 'surf') {
    if (!type) {
      await Promise.all([this.refillPool('web'), this.refillPool('surf')])

      return
    }

    this.log.debug('Refilling view pool', type)
    const viewPool = type === 'surf' ? this.viewPoolSurfProtocol : this.viewPoolWebPages
    try {
      await viewPool.fill(
        () => {
          const fullData = {
            id: generateID(),
            partition: 'persist:horizon',
            url: type === 'surf' ? 'surf://surf/resource/blank' : 'about:blank',
            title: pickLang('Yeni Sekme', 'New Tab'),
            faviconUrl: '',
            navigationHistoryIndex: -1,
            navigationHistory: [],
            permanentlyActive: false,
            extractedResourceId: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          } satisfies WebContentsViewData

          this.log.debug('Creating WebContentsView with data:', fullData)
          return new WebContentsView(fullData, this)
        },
        (view) => view.preloadWebContents({ activate: false }),
        (view) => view.onDestroy()
      )
    } catch (error) {
      this.log.warn('View pool warm-up failed:', type, error)
    }
  }

  private reusePooledViewIfPossible(data: WebContentsViewData) {
    // The warm pools are prepared only in the shared default session.
    // Never hand a profile or workspace a view carrying another session.
    if (data.partition !== 'persist:horizon') return null

    if (this.viewPoolWebPages.size === 0 && this.viewPoolSurfProtocol.size === 0) {
      return null
    }

    const url = new URL(data.url)

    let view: WebContentsView | undefined
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      view = this.viewPoolWebPages.take()
    } else if (url.protocol === 'surf:') {
      view = this.viewPoolSurfProtocol.take()
    }

    // Use any available pooled view for web pages
    if (!view) {
      return null
    }

    this.log.debug('Found matching pooled WebContentsView:', view)

    if (data.permanentlyActive !== undefined) {
      view.changePermanentlyActive(data.permanentlyActive)
    }

    view.url.set(data.url)
    view.title.set(data.title ?? url.hostname)
    view.detectedApp.set(null)

    view.webContents?.loadURL(data.url)

    // Refill the pool asynchronously
    whenIdle(() => this.refillPool())

    return view
  }

  handleNewWindowRequest(viewId: string, details: NewWindowRequest) {
    this.log.debug('New window request received', viewId, details)
    this.emit(ViewManagerEmitterNames.NEW_WINDOW_REQUEST, details)
  }

  handleWindowResize() {
    this.emit(ViewManagerEmitterNames.WINDOW_RESIZE)
  }

  async changeOverlayState(changes: Partial<OverlayState>) {
    this.overlayState.update((state) => {
      const newState = { ...state, ...changes }
      return newState
    })
  }

  trackOverlayView(viewId: string, overlayViewId: string) {
    this.viewOverlays.set(viewId, overlayViewId)
  }

  getViewById(viewId: string) {
    const view = this.viewsValue.find((v) => v.id === viewId)
    if (!view) {
      this.log.warn(`WebContentsView with ID ${viewId} does not exist.`)
      return null
    }

    return view
  }

  private createViewData(data: Partial<WebContentsViewData>): WebContentsViewData {
    return {
      id: data.id || generateID(),
      partition: data.partition || 'persist:horizon',
      url: data.url || 'about:blank',
      title: data.title || '',
      faviconUrl: data.faviconUrl || '',
      navigationHistoryIndex: data.navigationHistoryIndex ?? -1,
      navigationHistory: data.navigationHistory ?? [],
      permanentlyActive: data.permanentlyActive ?? false,
      extractedResourceId: data.extractedResourceId || null,
      createdAt: data.createdAt || new Date().toISOString(),
      updatedAt: data.updatedAt || new Date().toISOString()
    } satisfies WebContentsViewData
  }

  create(data: Partial<WebContentsViewData>, fresh = false) {
    const fullData = this.createViewData(data)

    if (fullData.navigationHistory.length > 0) {
      fresh = true
    }

    if (!fresh) {
      const reusedView = this.reusePooledViewIfPossible(fullData)
      if (reusedView) {
        this.log.debug('Reusing pooled WebContentsView:', reusedView)
        this.views.update((views) => [...views, reusedView])
        return reusedView
      }
    }

    this.log.debug('Creating WebContentsView with data:', fullData)
    const view = new WebContentsView(fullData, this)
    this.views.update((views) => [...views, view])

    this.log.debug('Created WebContentsView:', view)
    return view
  }

  async postMountedWebContents(viewId: string, webContents: WebContents, activate = true) {
    this.log.debug('Mounted WebContentsView:', viewId)

    this.webContentsViews.set(viewId, webContents)
    this.emit(ViewManagerEmitterNames.CREATED, webContents)

    this.log.debug(`created with ID: ${viewId}`, webContents)

    if (activate) {
      // A freshly mounted split-view pane must not take over as the active view:
      // re-activate the primary instead, which shows the secondary pane beside it.
      const primaryId = this.activeViewIdValue
      if (this.splitViewIds.includes(viewId)) {
        const primary = primaryId ? this.getViewById(primaryId) : null
        // A preview currently owns the native surface: leave the split hidden.
        if (primary?.permanentlyActiveValue || this.shouldHideViewsValue) return webContents
        if (primary?.webContents && primaryId !== viewId) await this.activate(primary.id)
        else await this.activate(viewId, { keepOthers: true })
      } else {
        await this.activate(viewId)
      }
    }

    return webContents
  }

  /**
   * Split view: keeps a second tab view visible next to the active one. Passing
   * `null` hides it again by re-activating only the primary view.
   */
  async setSecondaryViewId(viewId: string | null) {
    await this.setSplitViewIds(viewId ? [viewId] : [])
  }

  async setSplitViewIds(ids: readonly string[], primaryId = this.activeViewIdValue) {
    const next = [...new Set(ids)].filter((id) => id && id !== primaryId).slice(0, 3)
    const prev = this.splitViewIds
    const prevPrimary = this.activeViewIdValue
    const sameSet =
      prev.length === next.length &&
      prev.every((id, i) => id === next[i]) &&
      prevPrimary === primaryId
    if (sameSet) return

    // Normal single-tab switching (neither before nor after has split panes):
    // tabsService.setActiveTab already activated the target view — never trigger a
    // redundant second HIDE_ALL + ACTIVATE subsurface teardown cycle.
    if (prev.length === 0 && next.length === 0) return

    // Check if the total visible set {primary, ...siblings} is identical (only focus switched
    // between panes of the SAME split group). In that case, avoid hideAll() flicker!
    const prevVisible = new Set([prevPrimary, ...prev].filter(Boolean))
    const nextVisible = new Set([primaryId, ...next].filter(Boolean))
    const sameVisibleGroup =
      prevVisible.size > 1 &&
      prevVisible.size === nextVisible.size &&
      [...nextVisible].every((id) => prevVisible.has(id))

    this.secondaryViewId = next[0] ?? null
    this.extraSplitViewIds = next.slice(1)
    const active = this.getActiveView()
    if (active?.permanentlyActiveValue || this.shouldHideViewsValue) return
    if (primaryId) {
      if (sameVisibleGroup) {
        const target = this.getViewById(primaryId)
        if (target?.webContents) {
          this.activeViewId.set(primaryId)
          target.webContents.syncWrapperBounds()
          for (const id of next) {
            this.getViewById(id)?.webContents?.syncWrapperBounds()
          }
          if (!target.isFocusedValue) {
            await target.webContents.action(WebContentsViewActionType.ACTIVATE)
          }
          this.emit(ViewManagerEmitterNames.ACTIVATED, target.webContents)
          return
        }
      }
      await this.activate(primaryId)
    }
  }
  /**
   * Activates a specific web contents view, making it visible and focused.
   * This method handles the complex logic of view activation, including:
   * - Managing overlay views
   * - Handling parent-child view relationships
   * - Ensuring proper view visibility state
   * - Coordinating with the window manager
   *
   * Before activating a view, it ensures all other views are hidden to maintain
   * proper view hierarchy and prevent visual conflicts.
   */
  async activate(viewId: string, opts?: { keepOthers?: boolean }) {
    const view = this.viewsValue.find((v) => v.id === viewId)
    if (!view) {
      this.log.warn(`WebContentsView with ID ${viewId} does not exist.`)
      return false
    }

    this.log.debug(`Activating WebContentsView with ID: ${viewId}`, view)

    if (!view.webContents) {
      this.log.warn(`WebContents for view with ID ${viewId} does not exist.`)
      return false
    }

    const keepOthers = Boolean(opts?.keepOthers)
    const alreadyInCurrentSplit =
      !keepOthers &&
      !view.dataValue.permanentlyActive &&
      this.splitViewIds.includes(view.id) &&
      this.activeViewIdValue !== null &&
      this.activeViewIdValue !== view.id

    if (alreadyInCurrentSplit) {
      // Switching focus to a sibling pane of the active split group: keep all panes attached!
      const prevPrimary = this.activeViewIdValue!
      const nextSiblings = [prevPrimary, ...this.splitViewIds.filter((id) => id !== view.id)]
      this.secondaryViewId = nextSiblings[0] ?? null
      this.extraSplitViewIds = nextSiblings.slice(1)
      view.webContents.syncWrapperBounds()
      const activated = view.isFocusedValue
        ? true
        : await view.webContents.action(WebContentsViewActionType.ACTIVATE)
      if (view.isPermanentlyClosed) return false
      this.activeViewId.set(view.id)
      if (activated === true) this.reclaimInactivePreviews(view)
      this.emit(ViewManagerEmitterNames.ACTIVATED, view.webContents)
      return true
    }

    const overlayViewId = this.viewOverlays.get(view.id)
    if (overlayViewId) {
      if (!view.dataValue.permanentlyActive && !keepOthers) {
        await this.hideAll()
      }
      this.log.debug(`Overlay view ID found for ${view.id}: ${overlayViewId}`, view)
      // If this view is an overlay, we might want to handle the parent view's state
      const overlayView = this.webContentsViews.get(overlayViewId)
      if (overlayView) {
        this.log.debug(`Activating overlay view with ID: ${overlayViewId}`, overlayView)
        await this.activate(overlayView.id, opts)
        return true
      } else {
        this.log.warn(`Overaly view with ID ${overlayViewId} does not exist.`)
        this.viewOverlays.delete(view.id) // Clean up if the overlay view does not exist
      }
    }

    if (view.isPermanentlyClosed || !view.webContents) return false

    const splitTargets =
      !keepOthers && !view.permanentlyActiveValue
        ? this.splitViewIds.filter((id) => id !== view.id)
        : []

    // Atomic single-tab switch: when no split siblings need attaching, let main detach
    // other views inside ACTIVATE directly (avoids HIDE_ALL -> focus main -> ACTIVATE flicker).
    const useAtomicHideOthers =
      !view.dataValue.permanentlyActive && !keepOthers && splitTargets.length === 0

    if (!view.dataValue.permanentlyActive && !keepOthers && !useAtomicHideOthers) {
      await this.hideAll()
    }

    // Split view: attach secondary panes with focus:false so they never steal focus
    // or emit FOCUS_CHANGED events that ping-pong active tab selection across panes.
    for (const id of splitTargets) {
      const secondary = this.viewsValue.find((v) => v.id === id)
      if (secondary && !secondary.isPermanentlyClosed && secondary.webContents) {
        secondary.webContents.syncWrapperBounds()
        await secondary.webContents.action(WebContentsViewActionType.ACTIVATE, { focus: false })
      }
    }
    view.webContents.syncWrapperBounds()
    const activated = await view.webContents.action(
      WebContentsViewActionType.ACTIVATE,
      useAtomicHideOthers ? { hideOthers: true } : undefined
    )
    if (view.isPermanentlyClosed) return false
    if (!keepOthers) {
      this.activeViewId.set(view.id)
      if (activated === true) this.reclaimInactivePreviews(view)
    }

    this.emit(ViewManagerEmitterNames.ACTIVATED, view.webContents)

    return true
  }

  private reclaimInactivePreviews(active: WebContentsView) {
    if (
      !this.config.settingsValue.memory_saver ||
      get(active.uiLocation) !== ViewLocation.Tab ||
      active.permanentlyActiveValue ||
      this.shouldHideViewsValue
    )
      return

    const protectedIds = new Set<string>()
    for (const [parent, overlay] of this.viewOverlays) {
      protectedIds.add(parent)
      protectedIds.add(overlay)
    }
    if (this.activeSidebarView) protectedIds.add(this.activeSidebarView.id)
    for (const id of this.splitViewIds) protectedIds.add(id)

    for (const view of this.viewsValue) {
      if (
        !canReclaimPreview({
          memorySaver: true,
          hasActiveView: true,
          isActive: view === active,
          isTab: get(view.uiLocation) === ViewLocation.Tab,
          isProtected:
            protectedIds.has(view.id) ||
            view.permanentlyActiveValue ||
            view.isFocusedValue ||
            view.isFullScreenValue
        })
      )
        continue

      // Only the expendable image is cleared; the mounted renderer stays live.
      if (view.webContents) view.webContents.releasePreview()
      else if (view.screenshotValue) view.screenshot.set(null)
    }
  }

  releaseClosedTabView(view: WebContentsView) {
    try {
      view.closePermanently()
    } finally {
      this.views.update((views) => views.filter((item) => item !== view))
      this.webContentsViews.delete(view.id)
      this.viewOverlays.delete(view.id)
      if (this.activeViewIdValue === view.id) this.activeViewId.set(null)
      if (this.splitViewIds.includes(view.id)) {
        const remaining = this.splitViewIds.filter((id) => id !== view.id)
        this.secondaryViewId = remaining[0] ?? null
        this.extraSplitViewIds = remaining.slice(1)
      }
      if (this.activeSidebarView === view) this.setSidebarState({ view: null })
      this.emit(ViewManagerEmitterNames.DELETED, view.id)
    }
  }

  forgetMountedRenderer(viewId: string, renderer: WebContents): boolean {
    if (this.webContentsViews.get(viewId) !== renderer) return false
    this.webContentsViews.delete(viewId)
    if (this.activeViewIdValue === viewId) this.activeViewId.set(null)
    this.emit(ViewManagerEmitterNames.DELETED, viewId)
    return true
  }

  async destroy(viewId: string) {
    const renderer = this.webContentsViews.get(viewId)
    if (!renderer) {
      this.log.warn(`WebContentsView with ID ${viewId} does not exist.`)
      return false
    }

    renderer.view.destroy()
    return true
  }

  async hideAll() {
    // @ts-ignore
    await window.api.webContentsViewManagerAction(WebContentsViewManagerActionType.HIDE_ALL)
  }

  async showViews() {
    this.emit(ViewManagerEmitterNames.SHOW_VIEWS)

    const view = this.getActiveView()
    if (view) {
      this.activate(view.id)
    }

    // const activeTab = this.tabsManager.activeTabValue
    // if (activeTab?.type === 'page') {
    //   const activeView = this.views.get(activeTab.id)
    //   if (activeView) {
    //     this.activate(activeView.id)
    //   } else {
    //     this.log.warn(`Active view with ID ${activeTab.id} does not exist.`)
    //   }
    // }
  }

  async hideViews(emitEvent = true) {
    if (emitEvent && this.config.settingsValue.memory_saver !== true) {
      const activeView = this.getActiveView()
      if (activeView?.webContents) {
        await activeView.webContents.refreshScreenshot()
      }
    }

    // @ts-ignore
    window.api.webContentsViewManagerAction(WebContentsViewManagerActionType.HIDE_ALL)
  }

  updateViewBounds(viewId: string, bounds: Electron.Rectangle) {
    const view = this.getViewById(viewId)
    if (!view) {
      this.log.warn(`WebContentsView with ID ${viewId} does not exist. Cannot update bounds.`)
      return
    }

    if (!view.webContents) {
      this.log.warn(
        `WebContents for view with ID ${viewId} is not initialized. Cannot update bounds.`
      )
      return
    }

    this.log.debug(`Updating bounds for WebContentsView with ID: ${viewId}`, bounds)
    view.webContents.setBounds(bounds)
  }

  setSidebarState({ open, view }: { open?: boolean; view?: WebContentsView | null }) {
    if (view !== undefined) this.activeSidebarView = view
    if (open !== undefined) {
      this.sidebarViewOpen = open

      this.emit(ViewManagerEmitterNames.SIDEBAR_CHANGE, open, view ?? undefined)
    }
  }

  getActiveView(): WebContentsView | null {
    const activeViewId = this.activeViewIdValue
    if (activeViewId) {
      return this.getViewById(activeViewId)
    }
    return null
  }

  toggleSidebar() {
    this.setSidebarState({ open: !this.sidebarViewOpen })
  }

  openViewInSidebar(view: WebContentsView) {
    this.setSidebarState({ open: true, view })
    return view
  }

  openResourceInSidebar(resourceId: string) {
    return this.openURLInSidebar(`surf://surf/resource/${resourceId}`)
  }

  openURLInSidebar(url: string) {
    if (this.activeSidebarView && this.activeSidebarView.webContents) {
      const activeUrl = parseUrlIntoCanonical(this.activeSidebarView.dataValue.url)
      const requestedUrl = parseUrlIntoCanonical(url)
      if (activeUrl !== requestedUrl) {
        this.activeSidebarView.webContents.loadURL(url)
      }

      this.setSidebarState({ open: true, view: this.activeSidebarView })
      return this.activeSidebarView
    }

    const view = this.create({ url, permanentlyActive: true })
    this.setSidebarState({ open: true, view })
    return view
  }

  private async prepareNotebookView() {
    try {
      await this.notebookPool.fill(
        () => new WebContentsView(this.createViewData({ url: 'surf://surf/notebook' }), this),
        (view) => view.preloadWebContents({ activate: false }),
        (view) => view.onDestroy()
      )
    } catch (error) {
      this.log.error('Error preparing notebook view:', error)
    }
  }

  takePreparedNotebook(): WebContentsView | undefined {
    const view = this.notebookPool.take()
    if (!view) return undefined

    this.views.update((views) => [...views, view])
    whenIdle(() => this.prepareNotebookView())
    return view
  }

  async openNewHomepage() {
    try {
      const prepared = this.takePreparedNotebook()
      if (!prepared) {
        return this.openURLInSidebar('surf://surf/notebook')
      }

      const view = this.openViewInSidebar(prepared)
      view.changePermanentlyActive(true)
      view.webContents?.activate()
      return view
    } catch (error) {
      this.log.error('Error opening new homepage:', error)
    }
  }

  onDestroy() {
    this.viewEvents.dispose()
    this.unsubs.forEach((unsub) => unsub())
    this.unsubs = []
    this.notebookPool.dispose((view) => view.onDestroy())

    this.viewPoolSurfProtocol.dispose((view) => view.onDestroy())
    this.viewPoolWebPages.dispose((view) => view.onDestroy())
  }

  static provide(resourceManager?: ResourceManager) {
    ViewManager.self = new ViewManager(resourceManager)
    return ViewManager.self
  }

  static use(): ViewManager {
    return ViewManager.self
  }
}

export const createViewManager = (resourceManager?: ResourceManager) =>
  ViewManager.provide(resourceManager)
export const useViewManager = () => ViewManager.use()
