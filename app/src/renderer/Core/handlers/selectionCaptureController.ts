import {
  WebContentsViewActionType,
  WebContentsViewEventType,
  WebContentsViewManagerActionType,
  WebViewEventSendNames,
  type Fn,
  type WebContentsViewEvent,
  type WebViewEventSelectionCaptureShow
} from '@deta/types'
import { TabsServiceEmitterNames, type TabsService } from '@deta/services/tabs'
import {
  loadWorkspaceState,
  recordWorkedSource,
  saveWorkspaceState
} from '../../Resource/components/researchDeskState'
import type { SelectionOverlayActionPayload, SelectionOverlayPayload } from '@deta/services/ipc'

import {
  computeSelectionOverlayBounds,
  type RectBox,
  type SelectionRect
} from './selectionOverlayBounds'
export { computeSelectionOverlayBounds, TOOLBAR_SIZE, PREVIEW_SIZE } from './selectionOverlayBounds'
export type { RectBox, SelectionRect } from './selectionOverlayBounds'

const SELECTION_OVERLAY_ID = 'nitorel-selection-capture-overlay'
const NITOREL_PROFILE = 'https://nitorel.com/profil'

type ActiveSelectionSession = {
  token: string
  mode: 'toolbar' | 'preview'
  viewId: string
  quote: string
  title: string
  url: string
  rect: SelectionRect
  viewBounds: RectBox
  location: WebViewEventSelectionCaptureShow['location']
}

export class SelectionCaptureController {
  private readonly tabsService: TabsService
  private overlayCreated = false
  private overlayCreating: Promise<boolean> | null = null
  private session: ActiveSelectionSession | null = null
  private seq = 0
  private unsubs: Fn[] = []

  constructor(tabsService: TabsService) {
    this.tabsService = tabsService
  }

  private coreApi() {
    return window.api as unknown as {
      webContentsViewManagerAction: (type: string, payload?: unknown) => Promise<unknown>
      webContentsViewAction: (id: string, type: string, payload?: unknown) => Promise<unknown>
      sendSelectionOverlayUpdate?: (payload: SelectionOverlayPayload) => void
      onSelectionOverlayAction?: (cb: (payload: SelectionOverlayActionPayload) => void) => Fn
      openURL: (url: string, active: boolean) => void
    }
  }

  start(): () => void {
    const unsubWcv = window.preloadEvents.onWebContentsViewEvent((event: WebContentsViewEvent) => {
      if (event.type === WebContentsViewEventType.IPC_MESSAGE) {
        const { channel, args } = event.payload
        if (channel !== 'webview-page-event') return
        const eventType = args[0] as WebViewEventSendNames
        if (eventType === WebViewEventSendNames.SelectionCaptureShow) {
          void this.handleSelectionShow(event.viewId, args[1] as WebViewEventSelectionCaptureShow)
        } else if (eventType === WebViewEventSendNames.SelectionCaptureHide) {
          if (this.session && this.session.viewId === event.viewId) {
            void this.hide(false)
          }
        } else if (eventType === WebViewEventSendNames.SelectionCaptureEscape) {
          if (this.session && this.session.viewId === event.viewId) {
            void this.hide(true)
          }
        }
        return
      }

      if (
        this.session &&
        event.viewId === this.session.viewId &&
        (event.type === WebContentsViewEventType.WILL_NAVIGATE ||
          event.type === WebContentsViewEventType.DID_NAVIGATE ||
          event.type === WebContentsViewEventType.DID_START_LOADING)
      ) {
        void this.hide(false)
      }
    })

    const unsubTabActivated = this.tabsService.on(TabsServiceEmitterNames.ACTIVATED, () => {
      if (this.session) {
        void this.hide(false)
      }
    })

    const unsubTabDeleted = this.tabsService.on(TabsServiceEmitterNames.DELETED, () => {
      if (this.session) {
        void this.hide(false)
      }
    })

    const unsubOverlayAction = this.coreApi().onSelectionOverlayAction?.((action) => {
      void this.handleOverlayAction(action)
    })

    this.unsubs.push(unsubWcv, unsubTabActivated, unsubTabDeleted)
    if (unsubOverlayAction) this.unsubs.push(unsubOverlayAction)

    return () => this.dispose()
  }

  private async ensureOverlay(bounds: RectBox): Promise<boolean> {
    if (this.overlayCreated) return true
    if (this.overlayCreating) return this.overlayCreating

    this.overlayCreating = (async () => {
      try {
        const created = await this.coreApi().webContentsViewManagerAction(
          WebContentsViewManagerActionType.CREATE,
          {
            id: SELECTION_OVERLAY_ID,
            overlayId: 'selection-capture',
            isOverlay: true,
            bounds
          }
        )
        if (!created) return false
        this.overlayCreated = true
        return true
      } catch {
        return false
      } finally {
        this.overlayCreating = null
      }
    })()

    return this.overlayCreating
  }

  private async handleSelectionShow(viewId: string, data: WebViewEventSelectionCaptureShow) {
    const activeTab = this.tabsService.activeTabValue
    if (!activeTab || activeTab.view.id !== viewId) return
    if (!data?.text || !data.rect || !data.viewBounds || !data.url) return

    const token = `sel-${Date.now()}-${++this.seq}`
    const nextSession: ActiveSelectionSession = {
      token,
      mode: 'toolbar',
      viewId,
      quote: data.text,
      title: data.title || data.url,
      url: data.url,
      rect: data.rect,
      viewBounds: data.viewBounds,
      location: data.location
    }
    this.session = nextSession

    const bounds = computeSelectionOverlayBounds('toolbar', data.rect, data.viewBounds)
    const ready = await this.ensureOverlay(bounds)
    if (!ready || this.session?.token !== token) return

    await this.coreApi().webContentsViewAction(
      SELECTION_OVERLAY_ID,
      WebContentsViewActionType.SET_BOUNDS,
      bounds
    )
    await this.coreApi().webContentsViewAction(
      SELECTION_OVERLAY_ID,
      WebContentsViewActionType.BRING_TO_FRONT,
      {}
    )

    const desk = loadWorkspaceState(globalThis.localStorage)
    this.coreApi().sendSelectionOverlayUpdate?.({
      visible: true,
      token,
      mode: 'toolbar',
      viewId,
      quote: nextSession.quote,
      title: nextSession.title,
      url: nextSession.url,
      location: nextSession.location,
      preferredCollectionId: desk.selectedCollectionId
    })
  }

  private pushCurrentSession() {
    if (!this.session) return
    const desk = loadWorkspaceState(globalThis.localStorage)
    this.coreApi().sendSelectionOverlayUpdate?.({
      visible: true,
      token: this.session.token,
      mode: this.session.mode,
      viewId: this.session.viewId,
      quote: this.session.quote,
      title: this.session.title,
      url: this.session.url,
      location: this.session.location,
      preferredCollectionId: desk.selectedCollectionId
    })
  }

  private async handleOverlayAction(action: SelectionOverlayActionPayload) {
    if (action.type === 'ready') {
      this.pushCurrentSession()
      return
    }
    if (!this.session || action.token !== this.session.token) return

    if (action.type === 'open-preview') {
      this.session = { ...this.session, mode: 'preview' }
      const bounds = computeSelectionOverlayBounds(
        'preview',
        this.session.rect,
        this.session.viewBounds
      )
      await this.coreApi().webContentsViewAction(
        SELECTION_OVERLAY_ID,
        WebContentsViewActionType.SET_BOUNDS,
        bounds
      )
      await this.coreApi().webContentsViewAction(
        SELECTION_OVERLAY_ID,
        WebContentsViewActionType.BRING_TO_FRONT,
        {}
      )
      await this.coreApi().webContentsViewAction(
        SELECTION_OVERLAY_ID,
        WebContentsViewActionType.FOCUS,
        {}
      )
      const desk = loadWorkspaceState(globalThis.localStorage)
      this.coreApi().sendSelectionOverlayUpdate?.({
        visible: true,
        token: this.session.token,
        mode: 'preview',
        viewId: this.session.viewId,
        quote: this.session.quote,
        title: this.session.title,
        url: this.session.url,
        location: this.session.location,
        preferredCollectionId: desk.selectedCollectionId
      })
      return
    }

    if (action.type === 'saved-marks') {
      const current = loadWorkspaceState(globalThis.localStorage)
      const next = recordWorkedSource(current, {
        collectionId: action.collectionId,
        bookmarkId: action.bookmarkId,
        url: this.session.url,
        title: this.session.title,
        openedAt: Date.now(),
        location: this.session.location
      })
      saveWorkspaceState(next, globalThis.localStorage)
      return
    }

    if (action.type === 'open-profile') {
      this.coreApi().openURL(NITOREL_PROFILE, true)
      return
    }

    if (action.type === 'close') {
      await this.hide(action.restoreFocus !== false)
    }
  }

  async hide(restoreFocus: boolean) {
    const prev = this.session
    this.session = null
    if (!this.overlayCreated) return

    this.coreApi().sendSelectionOverlayUpdate?.({
      visible: false,
      token: prev?.token ?? ''
    })
    try {
      await this.coreApi().webContentsViewAction(
        SELECTION_OVERLAY_ID,
        WebContentsViewActionType.HIDE,
        {}
      )
    } catch (error) {
      console.error('[selection-capture] failed to hide selection overlay', error)
    }

    if (restoreFocus && prev) {
      const activeTab = this.tabsService.activeTabValue
      if (activeTab && activeTab.view.id === prev.viewId) {
        activeTab.view.webContents?.focus()
      }
    }
  }

  dispose() {
    this.unsubs.forEach((u) => u())
    this.unsubs = []
    if (this.overlayCreated) {
      void this.coreApi().webContentsViewAction(
        SELECTION_OVERLAY_ID,
        WebContentsViewActionType.DESTROY,
        {}
      )
      this.overlayCreated = false
    }
  }
}
