import { openIsolatedHtml } from './localHtmlRenderer'
import { consumeDocument, isLocalDocumentRequest } from './localDocumentRegistry'
import { bindLocalDocument, releaseLocalDocument } from './localDocumentSession'
import {
  createLocalDocumentIsolation,
  guardLocalDocumentContents,
  type LocalDocumentIsolation
} from './localDocumentIsolation'
import { isStoredLocalDocumentViewUrl } from './localDocumentIsolationPolicy'
import MarkdownIt from 'markdown-it'
import { handleZenInput } from './zenMode'
import { IPC_EVENTS_MAIN } from '@deta/services/ipc'
import {
  WebContentsViewActionType,
  WebContentsViewEventType,
  WebContentsViewEventTypeNames,
  WebContentsViewManagerActionType,
  type WebContentsViewCreateOptions
} from '@deta/types'
import { app, BrowserWindow, WebContentsView, session, nativeTheme } from 'electron'
import { validateIPCSender } from './ipcHandlers'
import { assertOrdinarySessionPartition } from './workspaceSessionBoundary'
import { IPCListenerUnsubscribe } from '@deta/services/ipc'
import { EventEmitterBase, useLogScope } from '@deta/utils'
import path from 'path'
import { isDev } from '@deta/utils/system'
import { checkIfSurfProtocolUrl, PDFViewerEntryPoint } from './utils'
import {
  crossesPrivilegedViewBoundary,
  isSafeExternalOpenUrl,
  normalizeColorScheme
} from './viewNavigationPolicy'
import { MessageChannelMain } from 'electron/main'
import { getUserConfig } from './config'
import { ListenerScope } from './listenerScope'
import {
  compactNavigationHistory,
  planNavigationRestore
} from '@deta/services/dist/views/navigationRestore.js'
import { isCrossSiteNavigation } from '@deta/services/dist/views/siteLock.js'
import { toggleReaderModeOnWebContents } from './readerMode'
import { normalizeGlanceUrl } from './glancePolicy'
import { createIncognitoWindow } from './incognitoWindow'
import { restoreHighlightsOnWebContents } from './webHighlightsStore'
import { syncForcedDark } from './forcedDarkMode'
import { applySiteCustomization, markSiteCustomizationEligible } from './siteCustomization'
import { syncNitorelAppsThemeCookie, syncNitorelAppsThemeOnWebContents } from './nitorelThemeSync'
import { matchEditableShortcut } from '../shared/shortcutPolicy'
import { triggerAutofillForActiveTab } from './passwordAutofillController'
import { handlePipViewDestroyed } from './pipWindow'

/*
 * Diagnostics (Linux perf hunt):
 * - NITOREL_SURF_NO_PRELOAD=1 loads web pages without the page preload script.
 * - NITOREL_SURF_PERF_LOG=1 prints how long each page takes to finish loading.
 */
const webPagePreload = (): string | undefined =>
  process.env.NITOREL_SURF_NO_PRELOAD === '1'
    ? undefined
    : path.resolve(__dirname, '../preload/webcontents.js')
const perfLog = process.env.NITOREL_SURF_PERF_LOG === '1'

const log = useLogScope('ViewManager')

type ContentData = {
  title: string
}

export class WCView {
  manager: WCViewManager

  id: string
  isOverlay: boolean
  attached: boolean
  inPip = false
  savedMainBounds: Electron.Rectangle | null = null
  explicitlyFocused = false
  opts: WebContentsViewCreateOptions
  wcv: WebContentsView
  private readonly eventListeners = new ListenerScope()

  contentData: ContentData = {
    title: ''
  }

  get isLocalDocument(): boolean {
    return this.localDocument !== undefined
  }

  constructor(
    opts: WebContentsViewCreateOptions,
    manager: WCViewManager,
    extraOpts?: Electron.WebContentsViewConstructorOptions,
    private readonly localDocument?: LocalDocumentIsolation
  ) {
    // Both regular and overlay views use this constructor. Dedicated sessions
    // are created by their own managers and must not be reachable here.
    assertOrdinarySessionPartition(opts.partition)
    this.manager = manager
    this.opts = opts

    log.log('[main] webcontentsview-create: creating new WebContentsView with options', opts)

    const parition = opts.partition || 'persist:horizon'
    const wcvSession = localDocument?.session ?? session.fromPartition(parition)

    // Get user theme to set initial background color and prevent white flash
    const userConfig = getUserConfig()
    const isDarkMode = userConfig.settings?.app_style === 'dark'
    const backgroundColor = this.opts.transparent ? '#00000000' : isDarkMode ? '#1a1a1a' : '#ffffff'

    const view = new WebContentsView({
      ...extraOpts,
      webPreferences: {
        session: wcvSession,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: localDocument ? true : (opts.sandbox ?? true),
        webSecurity: true,
        scrollBounce: true,
        defaultFontSize: 16,
        spellcheck: !localDocument && userConfig.settings?.spellcheck_enabled !== false,
        autoplayPolicy: 'document-user-activation-required',
        preload: localDocument
          ? localDocument.mode === 'html'
            ? undefined
            : path.resolve(__dirname, '../preload/localDocument.js')
          : opts.preload || webPagePreload(),
        additionalArguments: localDocument
          ? []
          : [
              ...(opts.additionalArguments || []),
              `--openLinksInGlance=${userConfig.settings?.open_links_in_glance !== false ? '1' : '0'}`
            ],
        transparent: opts.transparent,
        webviewTag: !localDocument && opts.sandbox === false
      }
    })

    this.wcv = view
    if (localDocument) guardLocalDocumentContents(view.webContents, localDocument)
    this.wcv.setBackgroundColor(backgroundColor)
    this.id = opts.id || view.webContents.id + ''
    this.isOverlay = opts.isOverlay ?? Boolean(opts.overlayId)
    this.attached = false
    if (
      !this.isLocalDocument &&
      !this.isOverlay &&
      opts.sandbox !== false &&
      (!opts.preload || opts.preload === webPagePreload())
    ) {
      markSiteCustomizationEligible(this.wcv.webContents)
    }

    if (opts.bounds) {
      log.log(
        '[main] webcontentsview-create: setting bounds for view with id',
        this.id,
        'to',
        opts.bounds
      )
      this.wcv.setBounds(opts.bounds)
    }

    log.log('[main] webcontentsview-create: view created successfully with id', this.id)
  }

  setBounds(bounds: Partial<Electron.Rectangle>) {
    log.log(
      '[main] webcontentsview-setBounds: setting bounds for view with id',
      this.id,
      'to',
      bounds
    )

    if (this.inPip) {
      const base = this.savedMainBounds ?? this.wcv.getBounds()
      this.savedMainBounds = { ...base, ...bounds }
      return
    }

    const currentBounds = this.wcv.getBounds()
    const fullBounds = {
      x: Math.round(bounds.x ?? currentBounds.x),
      y: Math.round(bounds.y ?? currentBounds.y),
      width: Math.round(bounds.width ?? currentBounds.width),
      height: Math.round(bounds.height ?? currentBounds.height)
    }

    if (
      fullBounds.x === currentBounds.x &&
      fullBounds.y === currentBounds.y &&
      fullBounds.width === currentBounds.width &&
      fullBounds.height === currentBounds.height
    ) {
      return
    }

    this.wcv.setBounds(fullBounds)
  }

  recreateWCVWithDifferentWebPreferences(webPreferences: Electron.WebPreferences) {
    if (this.isLocalDocument) throw new Error('Cannot recreate an isolated document as a web tab')
    if (perfLog) console.log(`[perf] view ${this.id.slice(0, 6)} re-created for a preload change`)
    const currentBounds = this.wcv.getBounds()
    const currentNavigationHistory = this.wcv.webContents.navigationHistory.getAllEntries()
    const currentNavigationHistoryIndex = this.wcv.webContents.navigationHistory.getActiveIndex()

    const wasAttached = this.attached
    if (wasAttached) this.manager.removeChildView(this)
    this.releaseNativeContents()

    log.log('[main] webcontentsview-recreate: re-creating WebContentsView with new preferences')

    assertOrdinarySessionPartition(this.opts.partition)
    const wcvSession = session.fromPartition(this.opts.partition || 'persist:horizon')

    // Get user theme to set initial background color and prevent white flash
    const userConfig = getUserConfig()
    const isDarkMode = userConfig.settings?.app_style === 'dark'
    const backgroundColor = this.opts.transparent ? '#00000000' : isDarkMode ? '#1a1a1a' : '#ffffff'

    this.wcv = new WebContentsView({
      webPreferences: {
        session: wcvSession,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
        scrollBounce: true,
        defaultFontSize: 16,
        spellcheck: userConfig.settings?.spellcheck_enabled !== false,
        autoplayPolicy: 'document-user-activation-required',
        preload: this.opts.preload || webPagePreload(),
        additionalArguments: this.opts.additionalArguments || [],
        transparent: this.opts.transparent,
        ...webPreferences
      }
    })

    if (
      !this.isOverlay &&
      webPreferences.sandbox !== false &&
      webPreferences.nodeIntegration !== true &&
      webPreferences.nodeIntegrationInSubFrames !== true &&
      webPreferences.contextIsolation !== false &&
      webPreferences.webSecurity !== false &&
      webPreferences.webviewTag !== true &&
      webPreferences.preload === webPagePreload()
    ) {
      markSiteCustomizationEligible(this.wcv.webContents)
    }
    this.wcv.setBackgroundColor(backgroundColor)
    if (currentBounds) {
      this.wcv.setBounds(currentBounds)
    }

    if (currentNavigationHistory.length > 0 && currentNavigationHistoryIndex >= 0) {
      this.wcv.webContents.navigationHistory.restore({
        index: currentNavigationHistoryIndex,
        entries: currentNavigationHistory
      })
    }
    this.manager.recreatedWCV(this, wasAttached)
  }
  loadRightPreload(newUrl: string, oldUrl: string) {
    if (this.isLocalDocument) return
    log.log('[main] webcontentsview: check if we need to re-create WCV', newUrl, oldUrl)

    if (!oldUrl) {
      log.log('[main] webcontentsview: no old URL to compare against')
      return
    }

    const newIsSurfUrl = checkIfSurfProtocolUrl(newUrl) && !newUrl.startsWith(PDFViewerEntryPoint)
    const oldIsSurfUrl = checkIfSurfProtocolUrl(oldUrl) && !oldUrl.startsWith(PDFViewerEntryPoint)

    // if we load a surf:// URL, we need to re-create the WebContentsView with a different preload
    if (newIsSurfUrl && !oldIsSurfUrl) {
      log.log(
        '[main] webcontentsview: loading surf:// URL, re-creating WCV with resource view preload'
      )
      this.recreateWCVWithDifferentWebPreferences({
        sandbox: false,
        nodeIntegration: false,
        contextIsolation: true,
        preload: path.resolve(__dirname, '../preload/resource.js')
      })
    } else if (!newIsSurfUrl && oldIsSurfUrl) {
      log.log(
        '[main] webcontentsview: loading non-surf:// URL, re-creating WCV with webcontents preload'
      )
      this.recreateWCVWithDifferentWebPreferences({
        preload: webPagePreload()
      })
    }
  }

  async loadURL(url: string) {
    // Renderer navigations may not turn a document into an ordinary/privileged tab.
    if (this.isLocalDocument || isStoredLocalDocumentViewUrl(url)) return
    try {
      const oldUrl = this.wcv.webContents.getURL()

      this.loadRightPreload(url, oldUrl)

      await this.wcv.webContents.loadURL(url)
    } catch (error) {
      log.error(`[main] Failed to load URL for WebContentsView ${this.id}:`, error)
    }
  }

  async loadOverlay() {
    if (this.isLocalDocument) return
    const qs = this.opts.overlayId ? `?overlayId=${encodeURIComponent(this.opts.overlayId)}` : ''
    void this.wcv.webContents.loadURL(`surf-internal://Core/Overlay/overlay.html${qs}`)
  }

  changePermanentlyActive(value: boolean) {
    this.opts.permanentlyActive = value
  }

  setLockedToSite(value: boolean) {
    this.opts.lockedToSite = value
  }

  reload(ignoreCache = false) {
    if (ignoreCache) this.wcv.webContents.reloadIgnoringCache()
    else this.wcv.webContents.reload()
  }

  canGoBack() {
    return !this.isLocalDocument && this.wcv.webContents.navigationHistory.canGoBack()
  }

  canGoForward() {
    return !this.isLocalDocument && this.wcv.webContents.navigationHistory.canGoForward()
  }

  goBack() {
    if (this.canGoBack()) {
      const newUrl = this.wcv.webContents.navigationHistory.getEntryAtIndex(
        this.wcv.webContents.navigationHistory.getActiveIndex() - 1
      )?.url
      log.log('[main] WebContentsView', this.id, 'navigating back to URL', newUrl)

      this.loadRightPreload(newUrl, this.wcv.webContents.getURL())

      this.wcv.webContents.navigationHistory.goBack()
    } else {
      log.warn(`[main] WebContentsView ${this.id} cannot go back`)
    }
  }

  goForward() {
    if (this.canGoForward()) {
      const newUrl = this.wcv.webContents.navigationHistory.getEntryAtIndex(
        this.wcv.webContents.navigationHistory.getActiveIndex() + 1
      )?.url
      log.log('[main] WebContentsView', this.id, 'navigating forward to URL', newUrl)

      this.loadRightPreload(newUrl, this.wcv.webContents.getURL())

      this.wcv.webContents.navigationHistory.goForward()
    } else {
      log.warn(`[main] WebContentsView ${this.id} cannot go forward`)
    }
  }

  insertText(text: string) {
    this.wcv.webContents.insertText(text)
  }

  getBounds(): Electron.Rectangle {
    return this.wcv.getBounds()
  }

  focus() {
    this.wcv.webContents.focus()
  }

  setAudioMuted(muted: boolean) {
    this.wcv.webContents.setAudioMuted(muted)
  }

  setZoomFactor(factor: number) {
    this.wcv.webContents.setZoomFactor(factor)
  }

  getZoomFactor() {
    return this.wcv.webContents.getZoomFactor()
  }

  openDevTools(mode: Electron.OpenDevToolsOptions['mode'] = 'detach') {
    this.wcv.webContents.openDevTools({ mode })
  }

  findInPage(text: string, options: Electron.FindInPageOptions) {
    if (!text || this.wcv.webContents.isDestroyed()) return 0
    return this.wcv.webContents.findInPage(text, options)
  }

  stopFindInPage(action: 'clearSelection' | 'keepSelection' | 'activateSelection') {
    if (this.wcv.webContents.isDestroyed()) return
    this.wcv.webContents.stopFindInPage(action)
  }

  print() {
    if (this.wcv.webContents.isDestroyed()) return
    this.wcv.webContents.print({})
  }

  executeJavascript(code: string, userGesture = false) {
    return this.wcv.webContents.executeJavaScript(code, userGesture)
  }

  downloadURL(url: string, options?: Electron.DownloadURLOptions) {
    if (this.isLocalDocument) return
    this.wcv.webContents.downloadURL(url, options)
  }

  isCurrentlyAudible() {
    return this.wcv.webContents.isCurrentlyAudible()
  }

  send(channel: string, args: any[]) {
    this.wcv.webContents.send(channel, ...args)
  }

  getNavigationHistory() {
    if (this.isLocalDocument) return { entries: [], index: -1 }
    const entries = this.wcv.webContents.navigationHistory.getAllEntries()
    const index = this.wcv.webContents.navigationHistory.getActiveIndex()

    return compactNavigationHistory(entries, index)
  }

  async capturePage(rect?: Electron.Rectangle, quality: 'low' | 'medium' | 'high' = 'low') {
    if (!this.wcv || !this.wcv.webContents || this.wcv.webContents.isDestroyed()) {
      log.warn(`[main] WebContentsView ${this.id} screenshot capture failed: no web contents`)
      return null
    }

    const nativeImage = await this.wcv.webContents.capturePage(rect)
    if (nativeImage.isEmpty()) {
      log.warn(`[main] WebContentsView ${this.id} screenshot capture failed: empty image`)
      return null
    }

    let opts = {
      quality: 'best'
    } as Electron.ResizeOptions

    if (quality === 'medium') {
      opts = {
        width: Math.floor(nativeImage.getSize().width / 1.5),
        height: Math.floor(nativeImage.getSize().height / 1.5),
        quality: 'better'
      }
    } else if (quality === 'low') {
      opts = {
        width: Math.floor(nativeImage.getSize().width / 3),
        height: Math.floor(nativeImage.getSize().height / 3),
        quality: 'good'
      }
    }

    const resizedImage = nativeImage.resize(opts)

    return resizedImage.toDataURL()
  }

  attachEventListener(
    event: WebContentsViewEventTypeNames | 'will-redirect' | 'before-input-event',
    callback: (...args: any[]) => void
  ): () => void {
    const owner = this.wcv.webContents
    owner.addListener(event as any, callback)
    return this.eventListeners.track(() => owner.removeListener(event as any, callback))
  }

  private releaseNativeContents() {
    this.eventListeners.clear((error) => log.warn('[main] Failed to remove view listener', error))
    const owner = this.wcv.webContents
    if (this.localDocument) {
      releaseLocalDocument(owner)
      this.localDocument.dispose()
    }
    if (owner.isDestroyed()) return
    owner.removeAllListeners()
    owner.close()
  }

  onDestroy() {
    log.log('[main] webcontentsview-destroy: destroying view with id', this.id)
    this.releaseNativeContents()
  }
}

export type WCViewManagerEvents = {
  create: (view: WCView) => void
  destroy: (view: WCView) => void
}

export class WCViewManager extends EventEmitterBase<WCViewManagerEvents> {
  window: BrowserWindow
  views: Map<string, WCView>
  activeViewId: string | null = null
  activeOverlayViewId: string | null = null

  ipcEventListeners: IPCListenerUnsubscribe[] = []

  constructor(window: BrowserWindow) {
    super()

    this.window = window
    this.views = new Map<string, WCView>()

    const config = getUserConfig()
    const initialColorScheme = normalizeColorScheme(config.settings?.app_style)
    // Set nativeTheme to allow websites to detect dark mode preference via prefers-color-scheme
    nativeTheme.themeSource = initialColorScheme
    void syncNitorelAppsThemeCookie(session.fromPartition('persist:horizon'), initialColorScheme)

    this.window.on('close', () => {
      log.log('[main] webcontentsview-destroy: main window closed, cleaning up')
      this.cleanup()
    })

    this.window.webContents.on('destroyed', () => {
      log.log('[main] webcontentsview-destroy: web contents destroyed, cleaning up')
      this.cleanup()
    })

    this.window.webContents.on('did-navigate', () => {
      log.log(
        '[main] webcontentsview-destroy: web contents finished load, removing left over views'
      )
      this.destoryAllViews()
    })

    this.attachIPCEvents()
  }

  applyColorSchemeToView(view: WCView, colorScheme: 'light' | 'dark') {
    // This method is now only used for overlay views
    // Regular views get color scheme injection via attachViewIPCEvents dom-ready handler
    if (view.wcv && !view.wcv.webContents.isDestroyed() && view.isOverlay) {
      const url = view.wcv.webContents.getURL()
      const isSurfUrl = checkIfSurfProtocolUrl(url) || url.startsWith('surf-internal://')
      const scheme = normalizeColorScheme(colorScheme)

      if (isSurfUrl) {
        view.wcv.webContents
          .executeJavaScript(
            `
          if (document.documentElement) {
            document.documentElement.dataset.colorScheme = ${JSON.stringify(scheme)};
            document.documentElement.style.colorScheme = ${JSON.stringify(scheme)};
          }
        `
          )
          .catch((err) => {
            log.warn('[main] Failed to inject color scheme into overlay view:', view.id, err)
          })
      }
    }
  }

  updateAllViewsColorScheme(colorScheme: 'light' | 'dark') {
    const scheme = normalizeColorScheme(colorScheme)
    log.log('[main] Updating all WebContentsView color schemes to:', scheme)

    // Set nativeTheme to allow websites to detect dark mode preference via prefers-color-scheme
    nativeTheme.themeSource = scheme
    void syncNitorelAppsThemeCookie(session.fromPartition('persist:horizon'), scheme)

    // Inject color scheme into all existing views (internal surf:// URLs and *.nitorel.com apps)
    this.views.forEach((view) => {
      if (view.wcv && !view.wcv.webContents.isDestroyed()) {
        const url = view.wcv.webContents.getURL()
        const isSurfUrl = checkIfSurfProtocolUrl(url) || url.startsWith('surf-internal://')

        if (isSurfUrl) {
          view.wcv.webContents
            .executeJavaScript(
              `
            if (document.documentElement) {
              document.documentElement.dataset.colorScheme = ${JSON.stringify(scheme)};
              document.documentElement.style.colorScheme = ${JSON.stringify(scheme)};
            }
          `
            )
            .catch((err) => {
              log.warn('[main] Failed to inject color scheme into view:', view.id, err)
            })
        } else if (!view.isOverlay && !view.isLocalDocument) {
          syncNitorelAppsThemeOnWebContents(view.wcv.webContents, scheme)
        }
      }
    })
  }

  getWebContentsViews() {
    return Array.from(this.views.values()).map((v) => v.wcv)
  }

  async createView(opts: WebContentsViewCreateOptions) {
    let documentIsolation: LocalDocumentIsolation | undefined
    let documentView: WCView | undefined
    try {
      // A duplicate logical ID must never orphan the existing native view.
      if (opts.id && this.views.has(opts.id)) {
        log.warn('[main] Rejecting duplicate native view creation for id:', opts.id)
        return null
      }

      const { navigationHistory, ...logOptions } = opts

      let { url, history } = planNavigationRestore(
        opts.url,
        navigationHistory,
        opts.navigationHistoryIndex
      )

      if (history?.entries.some((entry) => isStoredLocalDocumentViewUrl(entry.url))) {
        history = null
      }
      if (url && isStoredLocalDocumentViewUrl(url)) url = 'about:blank'

      const localDocumentRequest = Boolean(url && isLocalDocumentRequest(url))

      const localDocumentPath = localDocumentRequest && url ? consumeDocument(url) : undefined

      if (localDocumentRequest && !localDocumentPath) {
        throw new Error('Invalid or expired local document request')
      }

      const localHtml = Boolean(localDocumentPath && /\.html?$/i.test(localDocumentPath))

      if (localDocumentPath) {
        if (opts.isOverlay || opts.overlayId) throw new Error('Documents cannot be overlays')
        documentIsolation = createLocalDocumentIsolation(localHtml ? 'html' : 'viewer')
      }

      const newIsSurfUrl = !localDocumentRequest && url ? checkIfSurfProtocolUrl(url) : false

      log.log('[main] webcontentsview-create: creating new view with options', logOptions, {
        url,
        newIsSurfUrl
      })

      const view = new WCView(
        {
          ...opts,
          additionalArguments: [
            ...(opts.additionalArguments || []),
            `--userDataPath=${app.getPath('userData')}`,
            `--appPath=${app.getAppPath()}${isDev ? '' : '.unpacked'}`,
            `--pdf-viewer-entry-point=${PDFViewerEntryPoint}`,
            ...(process.env.ENABLE_DEBUG_PROXY ? ['--enable-debug-proxy'] : []),
            ...(process.env.DISABLE_TAB_SWITCHING_SHORTCUTS
              ? ['--disable-tab-switching-shortcuts']
              : [])
          ],
          // Remote tabs must never start with the privileged resource renderer.
          sandbox: !newIsSurfUrl,
          preload: newIsSurfUrl
            ? path.resolve(__dirname, '../preload/resource.js')
            : webPagePreload()
        },
        this,
        undefined,
        documentIsolation
      )
      if (documentIsolation) documentView = view

      log.log('[main] webcontentsview-create: registering id', view.id)
      this.views.set(view.id, view)

      if (opts.activate) {
        if (opts.isOverlay) {
          this.activeOverlayViewId = view.id

          this.hideAllViews()
        } else {
          this.activeViewId = view.id
        }

        this.addChildView(view)
      } else if (opts.permanentlyActive) {
        this.addChildView(view)
      }

      log.log('[main] webcontentsview-create: added view to window with id', view.id)

      this.attachViewIPCEvents(view)

      this.emit('create', view)

      if (localHtml && localDocumentPath && documentIsolation) {
        await openIsolatedHtml(view.wcv.webContents, localDocumentPath, documentIsolation)
      } else if (localDocumentPath && documentIsolation) {
        const markdown = new MarkdownIt({
          html: false,
          linkify: false
        })

        await bindLocalDocument(
          view.wcv.webContents,
          localDocumentPath,
          documentIsolation,
          (source) => markdown.render(source)
        )
        await view.wcv.webContents.loadURL(documentIsolation.entryUrl)
      } else if (history) {
        // Restore before any loadURL, but after native event handlers are attached.
        // Do not delay CREATE IPC until a network page finishes loading.
        try {
          void view.wcv.webContents.navigationHistory.restore(history).catch((error) => {
            log.warn('[main] Navigation history restore failed for view:', view.id, error)
          })
        } catch (error) {
          log.warn('[main] Navigation history restore could not start for view:', view.id, error)
        }
      } else if (url) {
        void view.loadURL(url)
      }

      this.positionOverlays()

      return view
    } catch (e) {
      if (documentView && this.views.get(documentView.id) === documentView) {
        this.destroyView(documentView)
      } else {
        documentIsolation?.dispose()
      }
      log.error('[main] webcontentsview-create: error creating view', e)
      return null
    }
  }

  createOverlayView(opts: WebContentsViewCreateOptions, extraOpts?: any) {
    const additionalArgs = [
      `--userDataPath=${app.getPath('userData')}`,
      `--appPath=${app.getAppPath()}${isDev ? '' : '.unpacked'}`,
      `--overlayId=${opts.overlayId || 'default'}`,
      ...(process.env.ENABLE_DEBUG_PROXY ? ['--enable-debug-proxy'] : []),
      ...(process.env.DISABLE_TAB_SWITCHING_SHORTCUTS ? ['--disable-tab-switching-shortcuts'] : [])
    ]

    log.log('createOverlayView with opts', opts, 'and args', additionalArgs)

    const view = new WCView(
      {
        partition: 'persist:surf-app-session',
        preload: path.resolve(__dirname, '../preload/overlay.js'),
        additionalArguments: additionalArgs,
        sandbox: false,
        transparent: true,
        isOverlay: true,
        ...opts
      },
      this,
      extraOpts
    )

    // view.wcv.setBorderRadius(18)

    log.log('[main] webcontentsview-create: registering id', view.id)
    this.views.set(view.id, view)
    this.activeOverlayViewId = view.id

    //this.addChildView(view)
    log.log('[main] webcontentsview-create: added view to window with id', view.id)

    this.emit('create', view)

    // Apply current color scheme to newly created overlay view
    const config = getUserConfig()
    const colorScheme = config?.settings?.app_style || 'light'
    this.applyColorSchemeToView(view, colorScheme)

    if (opts.preserveMainFocus) {
      const keepMainFocus = () => {
        if (!view.explicitlyFocused) {
          this.restoreMainWindowFocus()
        }
      }
      view.attachEventListener('dom-ready', keepMainFocus)
      view.attachEventListener('did-finish-load', keepMainFocus)
      setImmediate(keepMainFocus)
    }

    // When created via window.open(surf-internal://Core/Overlay/overlay.html?overlayId=...),
    // Chromium is already loading the overlay document; calling loadOverlay() again would
    // trigger a second navigation that wipes out mounted overlay content.
    if (opts.overlayId && !extraOpts) {
      log.log(
        '[main] webcontentsview-create: loading overlay for view with id',
        view.id,
        'and overlayId',
        opts.overlayId
      )

      void view.loadOverlay()
    }

    // view.wcv.webContents.on('blur', () => {
    //   log.log('[main] webcontentsview-blur: view with id', view.id, 'lost focus, hiding it')
    //   this.hideView(view.id)
    // })

    return view
  }

  positionOverlays() {
    if (!this.activeOverlayViewId) {
      log.log('[main] webcontentsview-positionOverlays: no active overlay view to position')
      return
    }

    const overlayView = this.views.get(this.activeOverlayViewId)
    if (!overlayView) {
      log.warn(
        '[main] webcontentsview-positionOverlays: no overlay view found with id',
        this.activeOverlayViewId
      )
      return
    }

    this.bringViewToFront(overlayView.id)
  }

  recreatedWCV(view: WCView, wasAttached: boolean) {
    log.log('[main] webcontentsview-recreated: view with id', view.id, 'was re-created')
    this.views.set(view.id, view)

    this.attachViewIPCEvents(view)
    if (wasAttached) this.addChildView(view)

    this.emit('create', view)
  }

  setViewBounds(id: string, bounds: Electron.Rectangle) {
    log.log('[main] webcontentsview-setBounds: setting bounds for view with id', id, 'to', bounds)
    const view = this.views.get(id)
    if (!view) {
      log.warn('[main] webcontentsview-setBounds: no view found with id', id)
      return
    }

    view.setBounds(bounds)
  }

  private openDocumentNavigation(view: WCView, url: string): boolean {
    if (!view.isLocalDocument) return false
    // Only explicit, trusted-core navigation requests reach this method.
    // Document-initiated navigation is denied before the normal tab handlers.
    if (isSafeExternalOpenUrl(url)) {
      IPC_EVENTS_MAIN.newWindowRequest.sendToWebContents(this.window.webContents, {
        url,
        disposition: 'foreground-tab',
        webContentsId: view.wcv.webContents.id,
        source: 'local-document'
      })
    }
    return true
  }

  async loadViewURL(id: string, url: string) {
    log.log('[main] webcontentsview-loadURL: loading URL', url, 'for view with id', id)
    const view = this.views.get(id)
    if (!view) {
      log.warn('[main] webcontentsview-loadURL: no view found with id', id)
      return
    }

    if (this.openDocumentNavigation(view, url)) return

    if (view.opts.lockedToSite && isCrossSiteNavigation(view.wcv.webContents.getURL(), url)) {
      IPC_EVENTS_MAIN.newWindowRequest.sendToWebContents(this.window.webContents, {
        url,
        disposition: 'foreground-tab',
        webContentsId: view.wcv.webContents.id,
        source: 'site-lock-navigation'
      })
      return
    }
    await view.loadURL(url)
  }

  addChildView(view: WCView) {
    if (view.inPip) return
    this.window.contentView.addChildView(view.wcv)
    view.attached = true
  }

  removeChildView(view: WCView) {
    if (view.inPip) return
    this.window.contentView.removeChildView(view.wcv)
    view.attached = false
  }

  detachForPip(view: WCView): void {
    if (view.inPip) return
    view.savedMainBounds = view.getBounds()
    if (view.attached && !this.window.isDestroyed()) {
      try {
        this.window.contentView.removeChildView(view.wcv)
      } catch {
        // ignore if already detached
      }
    }
    view.attached = false
    view.inPip = true
  }

  reattachFromPip(view: WCView, focusInMain = false): void {
    view.inPip = false
    if (view.wcv.webContents.isDestroyed() || this.window.isDestroyed()) return
    if (view.savedMainBounds) {
      view.wcv.setBounds(view.savedMainBounds)
    }
    if (focusInMain || this.activeViewId === view.id) {
      this.addChildView(view)
      this.positionOverlays()
      if (focusInMain) {
        this.activeViewId = view.id
        view.focus()
      }
    }
  }

  bringViewToFront(id: string) {
    try {
      log.log('[main] webcontentsview-bringToFront: bringing view with id', id, 'to front')

      const view = this.views.get(id)
      if (!view) {
        log.warn('[main] webcontentsview-bringToFront: no view found with id', id)
        return false
      }

      if (view.inPip) {
        if (!view.isOverlay) this.activeViewId = view.id
        return true
      }

      // Remove and re-add to bring to front
      this.removeChildView(view)
      this.addChildView(view)
      log.log('[main] Activated WebContentsView, brought to top for id:', view.id)

      if (view.isOverlay) {
        this.activeOverlayViewId = view.id
      } else {
        this.activeViewId = view.id
      }

      return true
    } catch (e) {
      log.warn('[main] Could not activate WebContentsView', e)
      return false
    }
  }

  private restoreMainWindowFocus() {
    if (!this.window.isDestroyed() && !this.window.webContents.isDestroyed()) {
      this.window.webContents.focus()
    }
  }

  activateView(
    id: string,
    opts?: { preserveMainFocus?: boolean; focus?: boolean; hideOthers?: boolean }
  ): boolean {
    log.log('[main] webcontentsview-activate: activating view with id', id)

    const view = this.views.get(id)
    if (!view) {
      log.warn('[main] webcontentsview-activate: no view found with id', id)
      return false
    }

    // Secondary split panes are attached without stealing focus or churning Wayland
    // subsurfaces — otherwise attaching sibling panes emits focus events that trigger
    // a recursive focus ping-pong loop across split panes.
    if (opts?.focus === false && !view.isOverlay) {
      if (!view.inPip && !view.attached) {
        this.addChildView(view)
      }
      this.positionOverlays()
      return true
    }

    // Atomic single-tab switch: detach other non-overlay, non-permanent views without
    // bouncing focus back to the main window in between (avoids Wayland focus/subsurface churn).
    if (opts?.hideOthers && !view.isOverlay && !view.opts.permanentlyActive) {
      this.views.forEach((other) => {
        if (
          other.id === view.id ||
          other.inPip ||
          other.isOverlay ||
          other.opts.permanentlyActive
        ) {
          return
        }
        if (other.attached) {
          try {
            this.removeChildView(other)
          } catch (e) {
            log.warn('[main] Could not hide sibling WebContentsView', e)
          }
        }
      })
    }

    const shouldPreserveMainFocus =
      view.isOverlay && Boolean(opts?.preserveMainFocus || view.opts.preserveMainFocus)
    if (shouldPreserveMainFocus) {
      view.explicitlyFocused = false
    }

    // Avoid removeChildView + addChildView subsurface teardown when focusing an
    // already-attached non-overlay view (e.g. clicking between split panes on Wayland).
    let success = true
    if (!view.isOverlay && view.attached && !view.inPip) {
      this.activeViewId = view.id
    } else {
      success = this.bringViewToFront(view.id)
    }

    this.positionOverlays()

    if (view.inPip) {
      this.restoreMainWindowFocus()
      return success
    }

    if (shouldPreserveMainFocus && !view.explicitlyFocused) {
      this.restoreMainWindowFocus()
      setImmediate(() => {
        if (!view.explicitlyFocused) {
          this.restoreMainWindowFocus()
        }
      })
    } else if (!view.wcv.webContents.isFocused()) {
      view.focus()
    }
    return success
  }

  showActiveView(id?: string) {
    const activeViewId = id || this.activeViewId
    log.log('[main] webcontentsview-showActiveView: showing active view with id', activeViewId)

    if (!activeViewId) {
      log.warn('[main] webcontentsview-showActiveView: no active view to show')
      return
    }

    const view = this.views.get(activeViewId)
    if (!view) {
      log.warn('[main] webcontentsview-activate: no view found with id', id)
      return false
    }

    if (!this.activeOverlayViewId || view.isOverlay) {
      log.log('[main] webcontentsview-activate: activating view with id', activeViewId)
      return this.activateView(activeViewId)
    }

    const overlayView = this.views.get(this.activeOverlayViewId)
    if (!overlayView) {
      log.warn('[main] webcontentsview-activate: no active overlay view found')
      return false
    }

    log.log(
      '[main] webcontentsview-activate: activating overlay view with id',
      this.activeOverlayViewId
    )
    return this.activateView(activeViewId)
  }

  hideView(id: string) {
    log.log('[main] webcontentsview-hide: hiding view with id', id)
    const view = this.views.get(id)
    if (!view) {
      log.warn('[main] webcontentsview-hide: no view found with id', id)
      return
    }

    try {
      this.removeChildView(view)
      if (view.isOverlay && this.activeOverlayViewId === view.id) {
        this.activeOverlayViewId = null
      }
      log.log('[main] webcontentsview-hide: view with id', id, 'hidden successfully')
    } catch (e) {
      log.warn('[main] Could not hide WebContentsView', e)
    }
  }

  hideAllViews(opts?: { hidePermanentlyActive?: boolean }) {
    const options = {
      hidePermanentlyActive: opts?.hidePermanentlyActive ?? false
    }

    log.log('[main] webcontentsview-hideAllViews: hiding all views with options', options)
    this.views.forEach((view) => {
      try {
        if (view.inPip) return
        if (view.opts.permanentlyActive && !options.hidePermanentlyActive) {
          log.log(
            '[main] webcontentsview-hideAllViews: skipping permanently active view with id',
            view.id
          )
          return
        }

        log.log('[main] webcontentsview-hideAllViews: hiding view with id', view.id)
        this.removeChildView(view)
      } catch (e) {
        log.warn('[main] Could not hide WebContentsView', e)
      }
    })

    // focus the main window after hiding all views
    this.window.webContents.focus()
  }

  destroyView(view: WCView) {
    try {
      log.log('[main] webcontentsview-destroy: destroying view with id', view.id)

      if (view.inPip) {
        handlePipViewDestroyed(view.id)
      }

      view.onDestroy()

      if (this.activeViewId === view.id) {
        log.log('[main] webcontentsview-destroy: clearing active view id', view.id)
        this.activeViewId = null
      }

      if (this.activeOverlayViewId === view.id) {
        log.log('[main] webcontentsview-destroy: clearing active overlay view id', view.id)
        this.activeOverlayViewId = null
      }

      if (!this.window.isDestroyed()) {
        this.window.contentView.removeChildView(view.wcv)
        log.log('[main] Removed WebContentsView from window for id:', view.id)
      }

      this.emit('destroy', view)
    } catch (e) {
      log.warn('[main] Could not remove child view', e)
    }

    this.views.delete(view.id)
  }

  destoryAllViews() {
    log.log('[main] webcontentsview-destroy: destroying all views')

    this.views.forEach((view) => {
      this.destroyView(view)
    })

    if (this.window.isDestroyed()) return

    const remainingViews = this.window.contentView.children
    if (remainingViews.length > 0) {
      log.warn(
        '[main] webcontentsview-destroy: some views were not removed, remaining:',
        remainingViews.length
      )
      remainingViews.forEach((remainingView) => {
        this.window.contentView.removeChildView(remainingView)
      })
    }
  }

  setupMessagePort(view: WCView) {
    log.log('Creating new messagePort channel')
    const { port1, port2 } = new MessageChannelMain()

    log.log('Sending port1 to core renderer')
    this.window.webContents.postMessage('port', { portId: view.id }, [port1])

    log.log('Sending port2 to WebContentsView')
    view.wcv.webContents.postMessage('port', null, [port2])
  }

  refreshViewContentData(view: WCView) {
    const currentTitle = view.wcv.webContents.getTitle() || ''
    if (currentTitle && currentTitle !== view.contentData.title) {
      view.contentData.title = currentTitle

      IPC_EVENTS_MAIN.webContentsViewEvent.sendToWebContents(this.window.webContents, {
        type: WebContentsViewEventType.PAGE_TITLE_UPDATED,
        viewId: view.id,
        payload: { title: view.contentData.title, explicitSet: false }
      })
    }
  }

  getViewByWebContentsId(webContentsId: number): WCView | null {
    for (const view of this.views.values()) {
      if (view.wcv.webContents.id === webContentsId) {
        return view
      }
    }
    return null
  }

  attachViewIPCEvents(view: WCView) {
    // TODO: find way to automatically forward all events from WebContentsView to IPC without manually attaching each one
    let loadStartedAt = 0
    const trace = (what: string, extra = '') => {
      if (!perfLog) return
      const since = loadStartedAt ? `${Date.now() - loadStartedAt} ms` : '-'
      console.log(`[perf] view ${view.id.slice(0, 6)} ${what} +${since} ${extra}`)
    }
    if (perfLog) {
      view.attachEventListener('did-navigate', (_e, url) => trace('did-navigate', url))
      view.attachEventListener('dom-ready', () => trace('dom-ready', view.wcv.webContents.getURL()))
      view.attachEventListener('did-stop-loading', () =>
        trace('did-stop-loading', view.wcv.webContents.getURL())
      )
      view.attachEventListener('did-fail-load', (_e, code, desc, url, isMainFrame) =>
        trace('did-fail-load', `${code} ${desc} main=${isMainFrame} ${url}`)
      )
    }
    view.attachEventListener('did-start-loading', () => {
      loadStartedAt = Date.now()
      trace('did-start-loading')
      IPC_EVENTS_MAIN.webContentsViewEvent.sendToWebContents(this.window.webContents, {
        type: WebContentsViewEventType.DID_START_LOADING,
        viewId: view.id,
        payload: undefined
      })
    })

    view.attachEventListener('did-stop-loading', () => {
      IPC_EVENTS_MAIN.webContentsViewEvent.sendToWebContents(this.window.webContents, {
        type: WebContentsViewEventType.DID_STOP_LOADING,
        viewId: view.id,
        payload: undefined
      })
    })

    view.attachEventListener('did-finish-load', () => {
      if (perfLog && loadStartedAt) {
        console.log(
          `[perf] did-finish-load after ${Date.now() - loadStartedAt} ms: ${view.wcv.webContents.getURL()}`
        )
      }
      if (!view.isOverlay && !view.isLocalDocument) {
        void restoreHighlightsOnWebContents(view.wcv.webContents)
      }
      IPC_EVENTS_MAIN.webContentsViewEvent.sendToWebContents(this.window.webContents, {
        type: WebContentsViewEventType.DID_FINISH_LOAD,
        viewId: view.id,
        payload: undefined
      })

      this.refreshViewContentData(view)
    })

    view.attachEventListener('did-fail-load', (_e, ...args) => {
      IPC_EVENTS_MAIN.webContentsViewEvent.sendToWebContents(this.window.webContents, {
        type: WebContentsViewEventType.DID_FAIL_LOAD,
        viewId: view.id,
        payload: {
          errorCode: args[0],
          errorDescription: args[1],
          validatedURL: args[2],
          isMainFrame: args[3],
          frameProcessId: args[4],
          frameRoutingId: args[5]
        }
      })

      this.refreshViewContentData(view)
    })

    view.attachEventListener('dom-ready', () => {
      if (!view.isOverlay && !view.isLocalDocument) {
        void syncForcedDark(view.wcv.webContents, getUserConfig().settings)
        void applySiteCustomization(view.wcv.webContents, getUserConfig().settings)
      }
      IPC_EVENTS_MAIN.webContentsViewEvent.sendToWebContents(this.window.webContents, {
        type: WebContentsViewEventType.DOM_READY,
        viewId: view.id,
        payload: undefined
      })

      if (view.isLocalDocument) return
      this.setupMessagePort(view)

      // Inject color scheme into newly created view (only for internal surf:// URLs)
      // This is the ONLY place where we inject color scheme for regular views
      const url = view.wcv.webContents.getURL()
      const isSurfUrl = checkIfSurfProtocolUrl(url) || url.startsWith('surf-internal://')

      if (isSurfUrl) {
        const config = getUserConfig()
        const colorScheme = normalizeColorScheme(config.settings?.app_style)

        view.wcv.webContents
          .executeJavaScript(
            `
          if (document.documentElement) {
            document.documentElement.dataset.colorScheme = ${JSON.stringify(colorScheme)};
            document.documentElement.style.colorScheme = ${JSON.stringify(colorScheme)};
          }
        `
          )
          .catch((err) => {
            log.warn('[main] Failed to inject color scheme into view:', view.id, err)
          })
      } else if (!view.isOverlay && !view.isLocalDocument) {
        const colorScheme = normalizeColorScheme(getUserConfig().settings?.app_style)
        syncNitorelAppsThemeOnWebContents(view.wcv.webContents, colorScheme)
      }
    })

    const isPrivilegedResourceUrl = (target: string) =>
      checkIfSurfProtocolUrl(target) && !target.startsWith(PDFViewerEntryPoint)

    const guardBoundaryNavigation = (event: Electron.Event, targetUrl: string) => {
      if (view.isLocalDocument || isStoredLocalDocumentViewUrl(targetUrl)) {
        event.preventDefault()
        return true
      }
      const currentUrl = view.wcv.webContents.getURL()
      if (!crossesPrivilegedViewBoundary(currentUrl, targetUrl, isPrivilegedResourceUrl)) {
        return false
      }
      // Never allow a sandbox:false resource view to navigate/redirect directly to an external
      // page (or vice versa) in-place; recreate the WebContentsView with the right sandbox/preload.
      event.preventDefault()
      void view.loadURL(targetUrl)
      return true
    }

    view.attachEventListener(
      'will-navigate',
      (event, url, isInPlace, isMainFrame, frameProcessId, frameRoutingId) => {
        if (view.isLocalDocument || isStoredLocalDocumentViewUrl(url)) {
          event.preventDefault()
          return
        }
        if (
          isMainFrame !== false &&
          !isInPlace &&
          view.opts.lockedToSite &&
          isCrossSiteNavigation(view.wcv.webContents.getURL(), url)
        ) {
          // Pinned tabs never leave their site: open the target in a new tab instead.
          event.preventDefault()
          IPC_EVENTS_MAIN.newWindowRequest.sendToWebContents(this.window.webContents, {
            url,
            disposition: 'foreground-tab',
            webContentsId: view.wcv.webContents.id,
            source: 'site-lock-navigation'
          })
          return
        }
        if (isMainFrame !== false && guardBoundaryNavigation(event, url)) return
        IPC_EVENTS_MAIN.webContentsViewEvent.sendToWebContents(this.window.webContents, {
          type: WebContentsViewEventType.WILL_NAVIGATE,
          viewId: view.id,
          payload: {
            url,
            isInPlace,
            isMainFrame,
            frameProcessId,
            frameRoutingId
          }
        })
      }
    )

    view.attachEventListener('will-redirect', (event, url, _isInPlace, isMainFrame) => {
      if (isMainFrame !== false) {
        guardBoundaryNavigation(event, url)
      }
    })

    view.attachEventListener('did-navigate', (_e, url, httpResponseCode, httpStatusText) => {
      IPC_EVENTS_MAIN.webContentsViewEvent.sendToWebContents(this.window.webContents, {
        type: WebContentsViewEventType.DID_NAVIGATE,
        viewId: view.id,
        payload: {
          url,
          httpResponseCode,
          httpStatusText
        }
      })

      this.refreshViewContentData(view)
    })

    view.attachEventListener(
      'did-navigate-in-page',
      (_e, url, isMainFrame, frameProcessId, frameRoutingId) => {
        IPC_EVENTS_MAIN.webContentsViewEvent.sendToWebContents(this.window.webContents, {
          type: WebContentsViewEventType.DID_NAVIGATE_IN_PAGE,
          viewId: view.id,
          payload: {
            url,
            isMainFrame,
            frameProcessId,
            frameRoutingId
          }
        })

        this.refreshViewContentData(view)
      }
    )

    let lastTargetUrl = ''
    view.attachEventListener('update-target-url', (_e, url) => {
      const nextUrl = url || ''
      if (nextUrl === lastTargetUrl) return
      lastTargetUrl = nextUrl
      IPC_EVENTS_MAIN.webContentsViewEvent.sendToWebContents(this.window.webContents, {
        type: WebContentsViewEventType.UPDATE_TARGET_URL,
        viewId: view.id,
        payload: { url: nextUrl }
      })
    })

    view.attachEventListener('page-title-updated', (_e, title, explicitSet) => {
      view.contentData.title = title

      IPC_EVENTS_MAIN.webContentsViewEvent.sendToWebContents(this.window.webContents, {
        type: WebContentsViewEventType.PAGE_TITLE_UPDATED,
        viewId: view.id,
        payload: { title, explicitSet }
      })
    })

    view.attachEventListener('page-favicon-updated', (_e, favicons) => {
      IPC_EVENTS_MAIN.webContentsViewEvent.sendToWebContents(this.window.webContents, {
        type: WebContentsViewEventType.PAGE_FAVICON_UPDATED,
        viewId: view.id,
        payload: { favicons }
      })
    })

    view.attachEventListener('media-started-playing', () => {
      IPC_EVENTS_MAIN.webContentsViewEvent.sendToWebContents(this.window.webContents, {
        type: WebContentsViewEventType.MEDIA_STARTED_PLAYING,
        viewId: view.id,
        payload: undefined
      })
    })

    view.attachEventListener('media-paused', () => {
      IPC_EVENTS_MAIN.webContentsViewEvent.sendToWebContents(this.window.webContents, {
        type: WebContentsViewEventType.MEDIA_PAUSED,
        viewId: view.id,
        payload: undefined
      })
    })

    view.attachEventListener('focus', () => {
      IPC_EVENTS_MAIN.webContentsViewEvent.sendToWebContents(this.window.webContents, {
        type: WebContentsViewEventType.FOCUS,
        viewId: view.id,
        payload: undefined
      })
    })

    view.attachEventListener('blur', () => {
      IPC_EVENTS_MAIN.webContentsViewEvent.sendToWebContents(this.window.webContents, {
        type: WebContentsViewEventType.BLUR,
        viewId: view.id,
        payload: undefined
      })
    })

    view.attachEventListener('found-in-page', (_e, result) => {
      IPC_EVENTS_MAIN.webContentsViewEvent.sendToWebContents(this.window.webContents, {
        type: WebContentsViewEventType.FOUND_IN_PAGE,
        viewId: view.id,
        payload: { result }
      })
    })

    view.attachEventListener('before-input-event', (event, input) => {
      if (handleZenInput(this.window, event, input)) return
      if (input.type !== 'keyDown') return
      const key = input.key.toLowerCase()

      if (!input.control && !input.meta && !input.alt && !input.shift && key === 'f1') {
        event.preventDefault()
        this.window.webContents.focus()
        IPC_EVENTS_MAIN.openCheatSheet.sendToWebContents(this.window.webContents)
        return
      }

      const action = matchEditableShortcut(
        input,
        getUserConfig().settings.shortcut_overrides,
        process.platform === 'darwin'
      )
      if (action) {
        event.preventDefault()
        const core = this.window.webContents
        switch (action) {
          case 'TOGGLE_TAB_ORIENTATION':
            core.focus()
            IPC_EVENTS_MAIN.toggleTabsPosition.sendToWebContents(core)
            break
          case 'TOGGLE_READER_MODE':
            void toggleReaderModeOnWebContents(view.wcv.webContents)
            break
          case 'TOGGLE_COMPACT_MODE':
            IPC_EVENTS_MAIN.toggleCompactMode.sendToWebContents(core)
            break
          case 'TOGGLE_SPLIT_VIEW':
            IPC_EVENTS_MAIN.toggleSplitView.sendToWebContents(core)
            break
          case 'OPEN_COMMAND_PALETTE':
            core.focus()
            IPC_EVENTS_MAIN.openCommandPalette.sendToWebContents(core)
            break
          case 'OPEN_SCREENSHOT':
            core.focus()
            IPC_EVENTS_MAIN.startScreenshotPicker.sendToWebContents(core)
            break
          case 'OPEN_READING_LIST':
            core.focus()
            IPC_EVENTS_MAIN.openReadingList.sendToWebContents(core)
            break
          case 'FIND_IN_PAGE':
            core.focus()
            IPC_EVENTS_MAIN.findInPage.sendToWebContents(core)
            break
          case 'PRINT_PAGE':
            view.print()
            break
          case 'NEW_INCOGNITO_WINDOW':
            createIncognitoWindow()
            break
          case 'OPEN_HISTORY':
            core.focus()
            IPC_EVENTS_MAIN.openHistory.sendToWebContents(core)
            break
          case 'OPEN_DOWNLOADS':
            core.focus()
            IPC_EVENTS_MAIN.openDownloads.sendToWebContents(core)
            break
          case 'OPEN_TAB_SEARCH':
            core.focus()
            IPC_EVENTS_MAIN.openTabSearch.sendToWebContents(core)
            break
          case 'AUTOFILL_PASSWORD':
            void triggerAutofillForActiveTab(view.wcv.webContents)
            break
        }
        return
      }

      if ((input.control || input.meta) && input.alt && !input.shift && /^[1-9]$/.test(key)) {
        event.preventDefault()
        IPC_EVENTS_MAIN.switchWorkspaceIndex.sendToWebContents(
          this.window.webContents,
          Number(key) - 1
        )
        return
      }
      if ((input.control || input.meta) && !input.alt && input.shift && key === 'c') {
        event.preventDefault()
        IPC_EVENTS_MAIN.copyActiveTabUrl.sendToWebContents(this.window.webContents)
        return
      }
      if (!(input.control || input.meta) || input.alt) return

      if (key === '+' || key === '=') {
        event.preventDefault()
        IPC_EVENTS_MAIN.pageZoom.sendToWebContents(this.window.webContents, 'in')
        return
      }

      if (!input.shift && (key === '-' || key === '_')) {
        event.preventDefault()
        IPC_EVENTS_MAIN.pageZoom.sendToWebContents(this.window.webContents, 'out')
        return
      }

      if (!input.shift && key === '0') {
        event.preventDefault()
        IPC_EVENTS_MAIN.pageZoom.sendToWebContents(this.window.webContents, 'reset')
      }
    })

    view.attachEventListener('ipc-message', (_e, channel, ...args) => {
      if (view.isLocalDocument) return
      if (channel === 'webview-page-event' && args[0] === 'glance_open') {
        const rawPayload = (args[1] && typeof args[1] === 'object' ? args[1] : null) as Record<
          string,
          unknown
        > | null
        const safeUrl = normalizeGlanceUrl(rawPayload?.url)
        if (!safeUrl) return
        this.window.webContents.focus()
        IPC_EVENTS_MAIN.openGlance.sendToWebContents(this.window.webContents, safeUrl)
        return
      }
      if (channel === 'webview-page-event' && args[0] === 'selection_capture_show') {
        if (this.activeViewId !== view.id) return
        const pageUrl = view.wcv.webContents.getURL()
        if (!/^https?:\/\//i.test(pageUrl)) return
        const rawPayload = (args[1] && typeof args[1] === 'object' ? args[1] : null) as Record<
          string,
          unknown
        > | null
        if (!rawPayload || typeof rawPayload.text !== 'string') return
        IPC_EVENTS_MAIN.webContentsViewEvent.sendToWebContents(this.window.webContents, {
          type: WebContentsViewEventType.IPC_MESSAGE,
          viewId: view.id,
          payload: {
            channel,
            args: [
              args[0],
              {
                ...rawPayload,
                url: pageUrl,
                title: view.wcv.webContents.getTitle(),
                viewBounds: view.getBounds()
              }
            ]
          }
        })
        return
      }
      IPC_EVENTS_MAIN.webContentsViewEvent.sendToWebContents(this.window.webContents, {
        type: WebContentsViewEventType.IPC_MESSAGE,
        viewId: view.id,
        payload: { channel, args }
      })
    })

    view.attachEventListener('enter-html-full-screen', () => {
      IPC_EVENTS_MAIN.webContentsViewEvent.sendToWebContents(this.window.webContents, {
        type: WebContentsViewEventType.ENTER_HTML_FULL_SCREEN,
        viewId: view.id,
        payload: undefined
      })
    })

    view.attachEventListener('leave-html-full-screen', () => {
      IPC_EVENTS_MAIN.webContentsViewEvent.sendToWebContents(this.window.webContents, {
        type: WebContentsViewEventType.LEAVE_HTML_FULL_SCREEN,
        viewId: view.id,
        payload: undefined
      })
    })
  }

  attachIPCEvents() {
    log.log('[main] webcontentsview-attachIPCEvents: attaching IPC event listeners')
    this.ipcEventListeners = [
      // Listen for theme toggle to update color scheme
      IPC_EVENTS_MAIN.toggleTheme.on((event) => {
        if (!validateIPCSender(event)) return

        const config = getUserConfig()
        const colorScheme = config.settings?.app_style || 'light'
        log.log('[main] Theme toggled, updating color scheme to:', colorScheme)
        this.updateAllViewsColorScheme(colorScheme)
      }),

      // Listen for settings updates to update color scheme
      IPC_EVENTS_MAIN.updateUserConfigSettings.on((event, settings) => {
        if (!validateIPCSender(event)) return

        if (settings.app_style) {
          log.log('[main] Settings updated, updating color scheme to:', settings.app_style)
          this.updateAllViewsColorScheme(settings.app_style)
        }
        if (typeof settings.open_links_in_glance === 'boolean') {
          this.views.forEach((v) => {
            if (!v.isOverlay && !v.isLocalDocument && !v.wcv.webContents.isDestroyed()) {
              v.wcv.webContents.send('nitorel:open-links-in-glance', settings.open_links_in_glance)
            }
          })
        }
      }),

      IPC_EVENTS_MAIN.webContentsViewManagerAction.handle(async (event, { type, payload }) => {
        try {
          if (!validateIPCSender(event)) return null

          log.log('[main] webcontentsview-manager-action: IPC event received', type)

          if (type === WebContentsViewManagerActionType.CREATE) {
            const view = await (payload.overlayId
              ? this.createOverlayView(payload)
              : this.createView(payload))
            if (view) {
              return { viewId: view.id, webContentsId: view.wcv.webContents.id }
            } else {
              return null
            }
          } else if (type === WebContentsViewManagerActionType.HIDE_ALL) {
            log.log('[main] webcontentsview-hideAll: IPC event received, hiding all views')
            this.hideAllViews()
            return true
          } else if (type === WebContentsViewManagerActionType.SHOW_ACTIVE) {
            log.log('[main] webcontentsview-showActive: IPC event received, showing active view')
            this.showActiveView(payload?.id)
            return true
          } else {
            return null
          }
        } catch (error) {
          log.error('[main] webcontentsview-manager-action: error handling IPC event', error)
          return null
        }
      }),

      IPC_EVENTS_MAIN.webContentsViewAction.handle(async (event, { viewId, action }) => {
        try {
          if (!validateIPCSender(event)) return null

          const { type, payload } = action

          log.log('[main] webcontentsview-action: IPC event received', viewId, type, payload)
          const view = this.views.get(viewId)
          if (!view) {
            log.warn('[main] webcontentsview-activate: no view found with id', viewId)
            return true
          }

          if (type === WebContentsViewActionType.ACTIVATE) {
            return this.activateView(view.id, payload)
          } else if (type === WebContentsViewActionType.BRING_TO_FRONT) {
            return this.bringViewToFront(view.id)
          } else if (type === WebContentsViewActionType.RELOAD) {
            view.reload()
            return true
          } else if (type === WebContentsViewActionType.GO_FORWARD) {
            view.goForward()
            return true
          } else if (type === WebContentsViewActionType.GO_BACK) {
            view.goBack()
            return true
          } else if (type === WebContentsViewActionType.DESTROY) {
            this.destroyView(view)
            return true
          } else if (type === WebContentsViewActionType.SET_BOUNDS) {
            view.setBounds(payload)
            return true
          } else if (type === WebContentsViewActionType.LOAD_URL) {
            if (this.openDocumentNavigation(view, payload.url)) return true
            if (
              view.opts.lockedToSite &&
              isCrossSiteNavigation(view.wcv.webContents.getURL(), payload.url)
            ) {
              IPC_EVENTS_MAIN.newWindowRequest.sendToWebContents(this.window.webContents, {
                url: payload.url,
                disposition: 'foreground-tab',
                webContentsId: view.wcv.webContents.id,
                source: 'site-lock-navigation'
              })
              return true
            }
            await view.loadURL(payload.url)
            return true
          } else if (type === WebContentsViewActionType.HIDE) {
            this.hideView(viewId)
            return true
          } else if (type === WebContentsViewActionType.INSERT_TEXT) {
            view.insertText(payload.text)
            return true
          } else if (type === WebContentsViewActionType.GET_URL) {
            return view.wcv.webContents.getURL()
          } else if (type === WebContentsViewActionType.CHANGE_PERMANENTLY_ACTIVE) {
            return view.changePermanentlyActive(payload)
          } else if (type === WebContentsViewActionType.SET_LOCKED_TO_SITE) {
            view.setLockedToSite(payload === true)
            return true
          } else if (type === WebContentsViewActionType.FOCUS) {
            view.explicitlyFocused = true
            if (view.isOverlay && this.activeOverlayViewId !== view.id) {
              this.bringViewToFront(view.id)
            } else if (this.activeViewId !== view.id) {
              this.bringViewToFront(view.id)
            }

            view.focus()
            return true
          } else if (type === WebContentsViewActionType.SET_AUDIO_MUTED) {
            view.setAudioMuted(payload)
            return true
          } else if (type === WebContentsViewActionType.SET_ZOOM_FACTOR) {
            view.setZoomFactor(payload)
            return true
          } else if (type === WebContentsViewActionType.GET_ZOOM_FACTOR) {
            return await view.getZoomFactor()
            return true
          } else if (type === WebContentsViewActionType.OPEN_DEV_TOOLS) {
            view.openDevTools(payload.mode)
            return true
          } else if (type === WebContentsViewActionType.SEND) {
            view.send(payload.channel, payload.args || [])
            return true
          } else if (type === WebContentsViewActionType.FIND_IN_PAGE) {
            return view.findInPage(payload.text, payload.options || {})
          } else if (type === WebContentsViewActionType.STOP_FIND_IN_PAGE) {
            view.stopFindInPage(payload.action)
            return true
          } else if (type === WebContentsViewActionType.PRINT) {
            view.print()
            return true
          } else if (type === WebContentsViewActionType.EXECUTE_JAVASCRIPT) {
            return await view.executeJavascript(payload.code, payload.userGesture)
          } else if (type === WebContentsViewActionType.DOWNLOAD_URL) {
            view.downloadURL(payload.url, payload.options)
            return true
          } else if (type === WebContentsViewActionType.IS_CURRENTLY_AUDIBLE) {
            return view.isCurrentlyAudible()
          } else if (type === WebContentsViewActionType.GET_NAVIGATION_HISTORY) {
            return view.getNavigationHistory()
          } else if (type === WebContentsViewActionType.CAPTURE_PAGE) {
            let hideAgain = false
            if (!view.attached) {
              this.addChildView(view)
              hideAgain = true
            }

            const image = await view.capturePage(payload?.rect, payload?.quality)

            if (hideAgain) {
              this.removeChildView(view)
            }

            return image
          }

          return false
        } catch (error) {
          log.error('[main] webcontentsview-create: error handling IPC event', error)
          return null
        }
      })
    ]
  }

  removeIPCEvents() {
    log.log(
      '[main] webcontentsview-removeIPCEvents: removing IPC event listeners',
      this.ipcEventListeners.length
    )
    this.ipcEventListeners.forEach((listener) => {
      listener()
    })
    this.ipcEventListeners = []
  }

  cleanup() {
    this.destoryAllViews()
    this.removeIPCEvents()
  }
}

export const attachWCViewManager = (window: BrowserWindow) => new WCViewManager(window)
