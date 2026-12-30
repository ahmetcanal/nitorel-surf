import {
  EventEmitterBase,
  getHostname,
  isDev,
  parseUrlIntoCanonical,
  type ScopedLogger,
  useDebounce,
  useLogScope
} from '@deta/utils'
import { KVStore, useKVTable } from '../kv'
import { ViewLocation, type Fn } from '@deta/types'
import { useViewManager, WebContentsView, ViewManager } from '../views'
import { buildCollectionSiteKeys, matchesCollectionSite } from '../views/siteLock'
import { compactNavigationHistory } from '../views/navigationRestore'
import { derived, get, writable, type Readable } from 'svelte/store'
import { ViewManagerEmitterNames, ViewType, WebContentsViewEmitterNames } from '../views/types'
import { spawnBoxSmoke } from '@deta/ui'
import {
  type TabItemEmitterEvents,
  type KVTabItem,
  TabItemEmitterNames,
  type CreateTabOptions,
  TabsServiceEmitterNames,
  type TabsServiceEmitterEvents
} from './tabs.types'
import { createNewTabBurstGuard } from './newTabBurst'
import { ResourceManager, useResourceManager } from '../resources'
import { useConfig } from '../config'
import { tick } from 'svelte'
import {
  DEFAULT_MAX_LIVE_UNPINNED_TABS,
  LRU_MIN_BACKGROUND_MS,
  TabLifecycle,
  canManuallySleepTab,
  canSleepTab,
  inspectTabLifecycle,
  isHostInSleepAllowlist,
  normalizeTabSleepAllowlist,
  normalizeTabSleepMinutes,
  selectLruTabsToSleep,
  type TabProtection
} from './tabLifecycle'
import { hasPendingDownload } from './downloadProtection'
import { useDownloadsManager } from '../downloads.svelte'
import { aiWork } from '../ai/aiWork'
import { getAIGenerationState } from '../ai/generationState'
import { selectNextActiveTabAfterClose } from './tabCloseSelectionPolicy'

export interface TabWorkspaceVisibilityProvider {
  getActiveWorkspaceId: () => string
  getTabWorkspaceId: (tabId: string) => string
  getArchivedTabIds: () => ReadonlySet<string>
  resolveTargetWorkspaceForUrl?: (url: string) => string
  restoreArchivedTab?: (tabId: string) => void
}

/**
 * Represents a single tab in the browser window. Each TabItem is associated with a WebContentsView
 * that displays the actual web content. TabItem manages the lifecycle and state of a browser tab,
 * including its title, view data, and position in the tab strip.
 */
export class TabItem extends EventEmitterBase<TabItemEmitterEvents> {
  manager: TabsService
  private log: ScopedLogger

  id: string
  index: number
  title: Readable<string>
  createdAt: Date
  updatedAt: Date
  view: WebContentsView
  pinned = $state<boolean>(false)
  customTitle = $state<string>('')
  sleeping = $state<boolean>(false)
  restoredFromCloud = false

  stateIndicator = $state<'none' | 'success'>('none')

  private unsubs: Fn[] = []
  private lastPersistedSnapshot = ''

  constructor(manager: TabsService, view: WebContentsView, data: KVTabItem) {
    super()
    this.log = useLogScope('TabItem')
    this.manager = manager

    this.id = data.id
    this.index = data.index
    this.createdAt = new Date(data.createdAt)
    this.updatedAt = new Date(data.updatedAt)
    this.view = view
    this.pinned = data.pinned ?? false
    this.customTitle = typeof data.customTitle === 'string' ? data.customTitle.trim() : ''
    this.syncSiteLock()

    this.title = derived(this.view.title, (title) => title)
    this.lastPersistedSnapshot = this.serializePersistedData(this.dataValue)

    this.unsubs.push(
      view.on(WebContentsViewEmitterNames.DATA_CHANGED, (data) => {
        this.syncSiteLock()
        this.debouncedUpdate({
          title: data.title,
          view: data
        })
      })
    )
  }

  private serializePersistedData(value: KVTabItem): string {
    try {
      return JSON.stringify(value)
    } catch {
      return ''
    }
  }

  syncSiteLock() {
    const locked = this.pinned || this.manager.isCollectionSiteUrl(this.view.urlValue)
    this.view.setLockedToSite(locked)
  }

  get titleValue() {
    return get(this.title)
  }

  get dataValue(): KVTabItem {
    const rawView = this.view.dataValue
    const compacted = compactNavigationHistory(
      rawView.navigationHistory,
      rawView.navigationHistoryIndex
    )
    return {
      id: this.id,
      index: this.index,
      title: this.view.titleValue,
      ...(this.customTitle ? { customTitle: this.customTitle } : {}),
      createdAt: this.createdAt.toISOString(),
      updatedAt: this.updatedAt.toISOString(),
      view: {
        ...rawView,
        navigationHistory: compacted.entries as Electron.NavigationEntry[],
        navigationHistoryIndex: compacted.index
      },
      pinned: this.pinned
    }
  }

  async update(data: Partial<KVTabItem>) {
    this.id = data.id ?? this.id
    this.index = data.index ?? this.index
    this.createdAt = data.createdAt ? new Date(data.createdAt) : this.createdAt
    this.updatedAt = data.updatedAt ? new Date(data.updatedAt) : this.updatedAt
    this.pinned = data.pinned ?? this.pinned
    if (data.customTitle !== undefined) {
      this.customTitle = data.customTitle.trim().slice(0, 80)
    }
    this.syncSiteLock()

    this.log.debug(`Updating tab ${this.id} with data:`, data)

    const payload = this.dataValue
    const serialized = this.serializePersistedData(payload)
    if (serialized && serialized === this.lastPersistedSnapshot) {
      return
    }
    this.lastPersistedSnapshot = serialized

    this.manager.update(this.id, payload)

    this.emit(TabItemEmitterNames.UPDATE, this)
  }

  debouncedUpdate = useDebounce((data: Partial<KVTabItem>) => {
    this.log.debug(`Debounced update for tab ${this.id}:`, data)
    this.update(data)
  }, 1000)

  copyURL() {
    this.view.copyURL()

    let currState = this.stateIndicator
    this.stateIndicator = 'success'
    setTimeout(() => {
      this.stateIndicator = currState
    }, 2000)
  }

  pin() {
    return this.manager.pinTab(this.id)
  }

  unpin() {
    return this.manager.unpinTab(this.id)
  }

  rename(customTitle: string) {
    return this.manager.renameTab(this.id, customTitle)
  }

  onDestroy() {
    this.unsubs.forEach((unsub) => unsub())

    this.emit(TabItemEmitterNames.DESTROY, this.id)
  }
}

class ClosedTabs {
  private MAX_CLOSED_TABS = 96
  private closedTabs: KVTabItem[] = []
  readonly store = writable<KVTabItem[]>([])

  private emit() {
    this.store.set(this.closedTabs.slice(0, 15))
  }

  push(tab: KVTabItem) {
    this.closedTabs.unshift(tab)
    if (this.closedTabs.length > this.MAX_CLOSED_TABS) this.closedTabs.pop()
    this.emit()
  }

  pop(): KVTabItem | undefined {
    const item = this.closedTabs.shift()
    this.emit()
    return item
  }

  removeAt(index: number): KVTabItem | undefined {
    if (index < 0 || index >= this.closedTabs.length) return undefined
    const [item] = this.closedTabs.splice(index, 1)
    this.emit()
    return item
  }

  get tabs() {
    return this.closedTabs
  }
}

/**
 * Central service for managing browser tabs. Handles tab creation, deletion, activation, and persistence.
 * This service maintains the state of all tabs, manages their order, and coordinates with the ViewManager
 * to handle the actual web content views associated with each tab.
 *
 * Features:
 * - Tab lifecycle management (create, delete, update)
 * - Tab state persistence using KV store
 * - Tab activation and focus handling
 * - History tracking for each tab
 */
export class TabsService extends EventEmitterBase<TabsServiceEmitterEvents> {
  private log: ScopedLogger
  private viewManager: ViewManager
  private resourceManager: ResourceManager
  private kv: KVStore<KVTabItem>
  private closedTabs: ClosedTabs
  private readonly lifecycle = new TabLifecycle()

  private _lastTabIndex = -1
  private newTabBurstGuard = createNewTabBurstGuard()
  private unsubs: Fn[] = []
  private collectionSiteKeys = new Set<string>()
  private sleepSweepTimer: ReturnType<typeof setInterval> | null = null
  private memorySaverEnabled = false
  private tabSleepMinutes = 30
  private tabSleepAllowlist: string[] = []
  private legacyBloatedTabIds: string[] = []
  private workspaceVisibilityProvider: TabWorkspaceVisibilityProvider | null = null
  private manualNavigateListeners = new Set<(tabId: string, url: string) => void>()

  ready: Promise<void>
  hydrated = $state<boolean>(false)

  tabs = $state<TabItem[]>([])
  activeTabId = $state<string | null>(null)
  activatedTabs = $state<string[]>([])

  activeTab: TabItem | null

  /**
   * Legacy store to make the contextManager work
   * @deprecated Use activeTab instead
   */
  activeTabStore = writable<TabItem | null>(null)

  static self: TabsService

  get tabsValue(): TabItem[] {
    return this.tabs
  }

  get activeTabIdValue(): string | null {
    return this.activeTabId
  }

  get activeTabValue(): TabItem | null {
    return this.activeTab
  }

  get activatedTabsValue(): string[] {
    return this.activatedTabs
  }

  get activeTabIndex(): number {
    return this.tabs.findIndex((e) => e.id === this.activeTabId)
  }

  constructor(viewManager?: ViewManager) {
    super()

    this.log = useLogScope('TabsService')
    this.viewManager = viewManager ?? useViewManager()
    this.resourceManager = useResourceManager()
    this.kv = useKVTable<KVTabItem>('tabs')
    this.closedTabs = new ClosedTabs()

    this.activeTab = $derived.by(() => {
      const activeId = this.activeTabId
      if (!activeId) {
        this.activeTabStore.set(null)
        return null
      }

      const tab = this.tabs.find((t) => t.id === activeId)
      if (!tab) {
        this.log.warn(`Active tab with id "${activeId}" not found`)
        this.activeTabStore.set(null)
        return null
      }

      this.log.debug('Active tab is now', tab.id)
      this.activeTabStore.set(tab)
      return tab
    })

    this.ready = this.init()
    this.initCollectionSiteLocks()
    this.initTabSleepScheduler()

    $inspect(this.tabs)
    $inspect(this.activeTab)

    if (isDev) {
      // @ts-ignore
      window.tabs = this
    }
  }

  private initCollectionSiteLocks() {
    if (typeof window === 'undefined') return
    const api = (
      window as unknown as {
        api?: {
          surfCollectionsGet?: () => Promise<{ items?: Array<{ url?: string }> }>
          onSurfCollectionsChanged?: (
            cb: (snapshot: { items?: Array<{ url?: string }> }) => void
          ) => () => void
        }
      }
    ).api
    if (!api) return

    const applySnapshot = (snapshot: { items?: Array<{ url?: string }> } | null | undefined) => {
      if (!snapshot || !Array.isArray(snapshot.items)) return
      this.setCollectionUrls(
        snapshot.items
          .map((item) => item?.url)
          .filter((url): url is string => typeof url === 'string' && url.length > 0)
      )
    }

    if (api.surfCollectionsGet) {
      void api
        .surfCollectionsGet()
        .then(applySnapshot)
        .catch((error) => this.log.warn('Failed to load collection site locks:', error))
    }

    if (api.onSurfCollectionsChanged) {
      const unsub = api.onSurfCollectionsChanged(applySnapshot)
      if (typeof unsub === 'function') {
        this.unsubs.push(unsub)
      }
    }
  }

  setCollectionUrls(urls: Iterable<string>) {
    this.collectionSiteKeys = buildCollectionSiteKeys(urls)
    this.syncTabSiteLocks()
  }

  setWorkspaceVisibilityProvider(provider: TabWorkspaceVisibilityProvider | null) {
    this.workspaceVisibilityProvider = provider
  }

  getWorkspaceVisibilityProvider(): TabWorkspaceVisibilityProvider | null {
    return this.workspaceVisibilityProvider
  }

  onManualNavigate(listener: (tabId: string, url: string) => void): Fn {
    this.manualNavigateListeners.add(listener)
    return () => {
      this.manualNavigateListeners.delete(listener)
    }
  }

  isCollectionSiteUrl(url: string): boolean {
    return matchesCollectionSite(url, this.collectionSiteKeys)
  }

  private syncTabSiteLocks() {
    for (const tab of this.tabs) {
      tab.syncSiteLock()
    }
  }

  private async init() {
    try {
      await this.kv.ready
      const initialTabs = await this.list()
      this.log.debug('Initializing TabsService with tabs:', initialTabs)
      this.tabs = initialTabs

      if (initialTabs.length > 0) {
        let savedActiveId: string | null = null
        try {
          savedActiveId =
            typeof window !== 'undefined'
              ? window.localStorage.getItem('nitorel-active-tab-v1')
              : null
        } catch {
          savedActiveId = null
        }
        const preferred =
          savedActiveId && initialTabs.some((t) => t.id === savedActiveId)
            ? savedActiveId
            : initialTabs[initialTabs.length - 1].id
        this.setActiveTab(preferred)
      } else {
        this.activeTabId = null
      }
    } finally {
      this.hydrated = true
      this.scheduleLegacyTabCompaction()
    }
  }

  private scheduleLegacyTabCompaction() {
    if (this.legacyBloatedTabIds.length === 0) return
    const queue = [...this.legacyBloatedTabIds]
    this.legacyBloatedTabIds = []

    const compactNext = () => {
      const nextId = queue.shift()
      if (!nextId) return
      const tab = this.tabs.find((t) => t.id === nextId)
      if (tab) {
        void this.kv.update(tab.id, tab.dataValue).catch(() => {})
      }
      if (queue.length > 0) {
        setTimeout(compactNext, 150)
      }
    }

    setTimeout(() => {
      if (typeof requestIdleCallback === 'function') {
        requestIdleCallback(() => compactNext(), { timeout: 10_000 })
      } else {
        compactNext()
      }
    }, 5000)
  }

  private async getLastTabIndex(): Promise<number> {
    if (this._lastTabIndex >= 0) {
      return this._lastTabIndex
    }

    const items = await this.kv.all()
    if (items.length === 0) {
      this._lastTabIndex = 0
      return this._lastTabIndex
    }

    this._lastTabIndex = Math.max(...items.map((item) => item.index))
    return this._lastTabIndex
  }

  private itemToTabItem(item: KVTabItem, freshView = false): TabItem | null {
    const compactedHistory = compactNavigationHistory(
      item.view?.navigationHistory,
      item.view?.navigationHistoryIndex
    )
    const compactViewData = {
      ...item.view,
      navigationHistory: compactedHistory.entries as Electron.NavigationEntry[],
      navigationHistoryIndex: compactedHistory.index
    }
    const view = freshView
      ? this.viewManager.create({ ...compactViewData, id: undefined }, true)
      : this.viewManager.create(compactViewData)
    if (!view) {
      this.log.warn(`View for tab with id "${item.id}" not found`)
      return null
    }

    return new TabItem(this, view, item)
  }

  async list(): Promise<TabItem[]> {
    this.log.trace('Listing all tabs')

    const raw = await this.kv.all()
    if (raw.length === 0) {
      this.log.debug('No tabs found')
      return []
    }

    const bloatedIds: string[] = []
    for (const item of raw) {
      const hist = item.view?.navigationHistory
      if (
        Array.isArray(hist) &&
        (hist.length > 50 ||
          hist.some((entry) => entry && typeof entry === 'object' && 'pageState' in entry))
      ) {
        bloatedIds.push(item.id)
      }
    }
    this.legacyBloatedTabIds = bloatedIds

    const tabs = raw
      .map((item) => this.itemToTabItem(item))
      .filter((item) => item !== null)
      .sort((a, b) => a.index - b.index) as TabItem[]

    return tabs
  }

  /**
   * Creates a new browser tab with the specified URL.
   * This method will:
   * 1. Create a new WebContentsView for the URL
   * 2. Generate a unique tab ID and index
   * 3. Persist the tab data to storage
   * 4. Activate the tab if specified in options
   *
   * @param url The URL to load in the new tab
   * @param opts Options for tab creation, such as whether to activate it immediately
   */
  async create(url: string, opts: Partial<CreateTabOptions> = {}): Promise<TabItem> {
    const options = {
      active: true,
      activate: false,
      ...opts
    } as CreateTabOptions

    if (url === 'surf-internal://core/Core/core.html') {
      this.log.warn('Attempted to open core URL directly, which is not allowed.')
      throw new Error('Cannot open core URL directly')
    }

    const view = await this.viewManager.create({ url })

    if (options.selectionHighlight) {
      view.highlightSelection(options.selectionHighlight)
    }

    this.log.debug('Creating new tab with view:', view, 'options:', options)

    // Smart positioning: if active tab is pinned, place new tab at the end
    let newIndex: number
    const activeTab = this.activeTab
    if (options.cloudRestore || (activeTab && activeTab.pinned)) {
      // Place at the end of all tabs
      newIndex = this.tabs.length
    } else if (this.activeTabIndex >= 0) {
      newIndex = this.activeTabIndex + 1
    } else {
      newIndex = Math.max(this.tabs.length, (await this.getLastTabIndex()) + 1)
    }

    const hostname = getHostname(url) || 'unknown'

    const item = await this.kv.create({
      title: hostname,
      view: view.dataValue,
      index: newIndex,
      ...(options.cloudRestore
        ? { pinned: options.cloudRestore.pinned, customTitle: options.cloudRestore.customTitle }
        : {})
    })

    const tab = new TabItem(this, view, item)
    tab.restoredFromCloud = !!options.cloudRestore
    const insertAt = Math.max(0, Math.min(newIndex, this.tabs.length))
    this.tabs = [...this.tabs.slice(0, insertAt), tab, ...this.tabs.slice(insertAt)]
    this._lastTabIndex = Math.max(this._lastTabIndex, newIndex, this.tabs.length - 1)

    if (options.active) {
      this.setActiveTab(item.id)
    } else if (options.activate) {
      this.activateTab(item.id)
    }

    this.emit(TabsServiceEmitterNames.CREATED, tab)

    return tab
  }

  async createWithView(
    view: WebContentsView,
    opts: Partial<CreateTabOptions> = {}
  ): Promise<TabItem> {
    const options = {
      active: true,
      activate: false,
      ...opts
    } as CreateTabOptions

    if (options.selectionHighlight) {
      view.highlightSelection(options.selectionHighlight)
    }

    this.log.debug('Creating new tab with view:', view, 'options:', options)

    const newIndex = (await this.getLastTabIndex()) + 1
    const hostname = getHostname(view.urlValue) || 'unknown'

    const item = await this.kv.create({
      title: hostname,
      view: view.dataValue,
      index: newIndex
    })

    const tab = new TabItem(this, view, item)
    this.tabs = [...this.tabs, tab]

    if (options.active) {
      this.setActiveTab(item.id)
    } else if (options.activate) {
      this.activateTab(item.id)
    }

    this.emit(TabsServiceEmitterNames.CREATED, tab)

    return tab
  }

  async openOrCreate(
    url: string,
    opts: Partial<CreateTabOptions> = {},
    isUserAction = false
  ): Promise<TabItem> {
    this.log.debug('Opening or creating tab for URL:', url, opts)

    const canonicalUrl = parseUrlIntoCanonical(url) ?? url
    const existingTab = this.tabs.find(
      (tab) => (parseUrlIntoCanonical(tab.view.urlValue) ?? tab.view.urlValue) === canonicalUrl
    )

    if (existingTab) {
      this.log.debug('Tab already exists, activating:', existingTab.id)

      if (opts.active) {
        await this.setActiveTab(existingTab.id, isUserAction)
      } else if (opts.activate) {
        this.activateTab(existingTab.id)
      }

      if (opts.selectionHighlight) {
        await existingTab.view.highlightSelection(opts.selectionHighlight)
      }

      return existingTab
    }

    this.log.debug('Tab does not exist, creating new one')
    return this.create(url, opts)
  }

  async get(id: string): Promise<TabItem | null> {
    try {
      this.log.debug('Getting tab with id:', id)
      const item = await this.kv.read(id)

      if (!item) {
        this.log.warn(`Tab with id "${id}" not found`)
        return null
      }

      const tabItem = this.itemToTabItem(item)
      if (!tabItem) {
        this.log.warn(`Tab with id "${id}" could not be converted to TabItem`)
        return null
      }

      return tabItem
    } catch (error) {
      this.log.error('Error getting tab:', error)
      return null
    }
  }

  async update(id: string, data: Partial<KVTabItem>) {
    try {
      this.log.debug('Updating tab with id:', id, 'data:', data)
      const item = await this.kv.update(id, data)

      this.log.debug('Tab updated:', item)

      // NOTE: we manually update the activeTabStore here as changes to the data are not tracked by the activeTabStore derived.by
      if (id === this.activeTabIdValue) {
        this.log.debug(
          'Updating activeTabStore for active tab',
          id,
          this.activeTabValue?.view.urlValue
        )
        this.activeTabStore.set(this.activeTabValue)
      }

      return !!item
    } catch (error) {
      this.log.error('Error updating tab:', error)
      return false
    }
  }

  /**
   * Closes a tab with special handling for pinned tabs.
   * If the tab is pinned, it will switch to the next available tab instead of deleting it.
   * If the tab is not pinned, it will be deleted normally.
   *
   * @param id The ID of the tab to close
   * @param userAction Whether this is a user-initiated action
   */
  async closeTab(id: string, userAction = false) {
    try {
      this.log.debug('Closing tab with id:', id)

      const tab = this.tabs.find((t) => t.id === id)
      if (!tab) {
        this.log.error('No tab found with id:', id)
        return
      }

      if (tab.pinned) {
        this.log.debug('Tab is pinned, jumping to next tab instead of closing')

        const allTabs = this.tabs
        let targetTab: TabItem | null = null

        const currentIndex = allTabs.findIndex((t) => t.id === id)
        const nextTabIndex = currentIndex + 1

        if (nextTabIndex < allTabs.length) {
          targetTab = allTabs[nextTabIndex]
        } else if (allTabs.length > 1) {
          targetTab = allTabs[allTabs.length - 2]
        }

        if (targetTab) {
          await this.setActiveTab(targetTab.id, userAction)
        }
      } else {
        // Delete regular tabs normally
        await this.delete(id, userAction)
      }
    } catch (error) {
      this.log.error('Error closing tab:', error)
    }
  }

  /**
   * Removes a tab. With `keepView` the tab's view survives (it is being moved, e.g. to the
   * sidebar): it is neither closed nor added to the reopen history.
   */
  async delete(
    id: string,
    userAction = false,
    spawnSmoke = true,
    opts: { keepView?: boolean } = {}
  ) {
    try {
      this.log.debug('Deleting tab with id:', id)

      const tab = this.tabs.find((t) => t.id === id)
      const tabIdx = this.tabs.findIndex((t) => t.id === id)
      let shouldOpenNewTabInWorkspace = false
      if (tab) {
        this.tabs = this.tabs.filter((t) => t.id !== id)
        if (!opts.keepView) this.closedTabs.push(tab.dataValue)
        this.activatedTabs = this.activatedTabs.filter((tabId) => tabId !== id)
        this.lifecycle.forget(id)

        if (this.activeTabId === id) {
          const provider = this.workspaceVisibilityProvider
          if (provider) {
            const decision = selectNextActiveTabAfterClose({
              remainingTabs: this.tabs,
              closedIndex: tabIdx,
              activeWorkspaceId: provider.getActiveWorkspaceId(),
              getTabWorkspaceId: provider.getTabWorkspaceId,
              archivedTabIds: provider.getArchivedTabIds()
            })
            if (decision.nextTabId) {
              this.setActiveTab(decision.nextTabId, userAction)
            } else {
              this.activeTabId = null
              shouldOpenNewTabInWorkspace = decision.openNewTabInWorkspace
            }
          } else if (this.tabs.length > 0) {
            const nextTab = this.tabs.at(tabIdx)
            if (nextTab) this.setActiveTab(nextTab.id, userAction)
            else this.setActiveTab(this.tabs.at(-1)!.id, userAction)
          } else {
            this.activeTabId = null
          }
        }

        tab.onDestroy()
        if (!opts.keepView) this.viewManager.releaseClosedTabView(tab.view)
      } else {
        this.log.warn(`Tab with id "${id}" not found`)
      }

      if (spawnSmoke) {
        const rect = document.getElementById(`tab-${id}`)?.getBoundingClientRect()
        if (rect) {
          spawnBoxSmoke(rect, {
            densityN: 30,
            size: 13,
            //velocityScale: 0.5,
            cloudPointN: 7
          })
        }
      }

      await this.kv.delete(id)

      this.emit(TabsServiceEmitterNames.DELETED, id)

      if (this.tabs.length <= 0 || shouldOpenNewTabInWorkspace) {
        this.openNewTabPage()
      }
    } catch (error) {
      this.log.error('Error deleting tab:', error)
    }
  }

  private initTabSleepScheduler() {
    if (typeof window === 'undefined') return
    let config
    try {
      config = useConfig()
    } catch {
      return
    }
    if (!config?.settings) return

    const syncTimer = () => {
      if (this.sleepSweepTimer !== null) {
        clearInterval(this.sleepSweepTimer)
        this.sleepSweepTimer = null
      }
      if (this.memorySaverEnabled && this.tabSleepMinutes > 0) {
        this.sleepSweepTimer = setInterval(() => {
          this.sweepIdleTabs()
        }, 30_000)
      }
    }

    const unsub = config.settings.subscribe((settings) => {
      const nextEnabled = settings?.memory_saver === true
      const nextMinutes = normalizeTabSleepMinutes(settings?.tab_sleep_minutes)
      const nextAllowlist = normalizeTabSleepAllowlist(settings?.tab_sleep_allowlist)
      const allowlistChanged =
        nextAllowlist.length !== this.tabSleepAllowlist.length ||
        nextAllowlist.some((h, idx) => h !== this.tabSleepAllowlist[idx])
      if (
        nextEnabled === this.memorySaverEnabled &&
        nextMinutes === this.tabSleepMinutes &&
        !allowlistChanged
      )
        return
      this.memorySaverEnabled = nextEnabled
      this.tabSleepMinutes = nextMinutes
      this.tabSleepAllowlist = nextAllowlist
      syncTimer()
      if (this.memorySaverEnabled && this.tabSleepMinutes > 0) {
        this.sweepIdleTabs()
      }
    })

    this.unsubs.push(unsub)
  }

  private getSharedTabProtectionState() {
    const downloads = useDownloadsManager()
    // Download records lack a source tab identity; protect every tab while active.
    const pendingDownload = downloads
      ? hasPendingDownload(downloads.downloads.values(), downloads.downloadInterceptors.size)
      : false
    const pendingAIWork = aiWork.hasPendingWork || getAIGenerationState().isGenerating
    const protectedIds = new Set<string>()
    for (const [parent, overlay] of this.viewManager.viewOverlays) {
      protectedIds.add(parent)
      protectedIds.add(overlay)
    }
    if (this.viewManager.activeSidebarView) protectedIds.add(this.viewManager.activeSidebarView.id)
    for (const id of this.viewManager.splitViewIds) protectedIds.add(id)
    return { pendingDownload, pendingAIWork, protectedIds }
  }

  private buildTabProtection(
    tab: TabItem,
    shared: { pendingDownload: boolean; pendingAIWork: boolean; protectedIds: Set<string> }
  ): TabProtection {
    const view = tab.view
    return {
      pinned: tab.pinned,
      mounted: !!view.webContents && !view.isPermanentlyClosed,
      externalPage: view.typeValue === ViewType.Page,
      protectedView:
        view.uiLocationValue !== ViewLocation.Tab ||
        view.permanentlyActiveValue ||
        view.isFocusedValue ||
        view.isFullScreenValue ||
        this.viewManager.activeViewIdValue === view.id ||
        this.viewManager.shouldHideViewsValue ||
        shared.protectedIds.has(view.id),
      loading: view.isLoadingValue,
      mediaReported: view.isMediaPlayingValue,
      formActivityObserved: view.hasObservedFormActivity,
      mediaActivityObserved: view.hasObservedMediaActivity,
      pendingDownload: shared.pendingDownload,
      pendingAIWork: shared.pendingAIWork,
      sleepAllowlisted: isHostInSleepAllowlist(view.urlValue, this.tabSleepAllowlist)
    }
  }

  canManuallySleep(id: string): boolean {
    if (id === this.activeTabId || !this.activatedTabs.includes(id)) return false
    const tab = this.tabs.find((t) => t.id === id)
    if (!tab || tab.sleeping) return false
    const shared = this.getSharedTabProtectionState()
    return canManuallySleepTab(this.buildTabProtection(tab, shared)).canSleep
  }

  sleepTab(id: string, opts: { manual?: boolean; now?: number } = {}): boolean {
    if (id === this.activeTabId || !this.activatedTabs.includes(id)) return false
    const tab = this.tabs.find((t) => t.id === id)
    if (!tab || tab.sleeping) return false

    const shared = this.getSharedTabProtectionState()
    const protection = this.buildTabProtection(tab, shared)

    if (opts.manual) {
      if (!canManuallySleepTab(protection).canSleep) return false
    } else {
      const now = opts.now ?? performance.now()
      const decision = canSleepTab(this.lifecycle.activity(tab.id, now), protection, {
        enabled: this.memorySaverEnabled && this.tabSleepMinutes > 0,
        idleThresholdMs: this.tabSleepMinutes * 60_000
      })
      if (!decision.canSleep) return false
    }

    this.log.debug('Putting idle tab to sleep to reclaim memory:', tab.id, tab.view.urlValue)
    tab.sleeping = true
    this.activatedTabs = this.activatedTabs.filter((tabId) => tabId !== id)
    return true
  }

  sweepIdleTabs(now = performance.now()): string[] {
    if (!this.memorySaverEnabled || this.tabSleepMinutes <= 0) return []
    const idleThresholdMs = this.tabSleepMinutes * 60_000
    const shared = this.getSharedTabProtectionState()
    const sleptIds: string[] = []

    for (const tab of this.tabs) {
      if (tab.id === this.activeTabId || tab.sleeping) continue
      if (!this.activatedTabs.includes(tab.id)) continue
      const protection = this.buildTabProtection(tab, shared)
      const decision = canSleepTab(this.lifecycle.activity(tab.id, now), protection, {
        enabled: true,
        idleThresholdMs
      })
      if (!decision.canSleep) continue

      this.log.debug('Sleeping idle background tab:', tab.id, tab.view.urlValue)
      tab.sleeping = true
      sleptIds.push(tab.id)
    }

    if (sleptIds.length > 0) {
      const sleptSet = new Set(sleptIds)
      this.activatedTabs = this.activatedTabs.filter((tabId) => !sleptSet.has(tabId))
    }

    // Enforce a soft LRU budget on live unpinned background tabs so heavy PKM sessions
    // stay fast and memory-bounded even before the full idle timer elapses.
    const lruCandidates = this.tabs
      .filter((tab) => !tab.pinned && !tab.sleeping && this.activatedTabs.includes(tab.id))
      .map((tab) => ({
        id: tab.id,
        activity: this.lifecycle.activity(tab.id, now),
        protection: this.buildTabProtection(tab, shared)
      }))

    const lruSleepIds = selectLruTabsToSleep(
      lruCandidates,
      DEFAULT_MAX_LIVE_UNPINNED_TABS,
      Math.min(LRU_MIN_BACKGROUND_MS, idleThresholdMs)
    )
    if (lruSleepIds.length > 0) {
      const lruSet = new Set(lruSleepIds)
      for (const tab of this.tabs) {
        if (lruSet.has(tab.id)) {
          this.log.debug('Sleeping LRU background tab to stay within memory budget:', tab.id)
          tab.sleeping = true
          sleptIds.push(tab.id)
        }
      }
      this.activatedTabs = this.activatedTabs.filter((tabId) => !lruSet.has(tabId))
    }

    return sleptIds
  }

  activateTab(id: string) {
    this.log.debug('Activating tab to id:', id)
    const tab = this.tabs.find((t) => t.id === id)
    if (tab?.sleeping) tab.sleeping = false
    this.activatedTabs = [...this.activatedTabs.filter((t) => t !== id), id]
  }

  async setActiveTab(id: string | null, userAction = false) {
    try {
      this.log.debug('Setting active tab to id:', id)

      this.activeTabId = id
      try {
        if (typeof window !== 'undefined') {
          if (id) window.localStorage.setItem('nitorel-active-tab-v1', id)
          else window.localStorage.removeItem('nitorel-active-tab-v1')
        }
      } catch {
        // ignore storage errors
      }
      this.lifecycle.select(
        id && this.tabs.some((tab) => tab.id === id) ? id : null,
        performance.now()
      )

      if (id) {
        const tab = this.tabs.find((t) => t.id === id)
        if (!tab) {
          this.log.warn(`Tab with id "${id}" not found`)
          return
        }

        this.activateTab(tab.id)
        this.viewManager.activate(tab.view.id)

        // To make the extensions work we need to inform the main process about the active tab's webContents id
        tab.view.waitForWebContentsReady().then((webContents) => {
          if (webContents && tab.id === this.activeTabIdValue) {
            // @ts-ignore
            window.api.setActiveTab(webContents.webContentsId)
          }
        })
      }

      // NOTE: Do we need this here? for "safety" reactivity shit afterwards?
      // or should this actually be inside the if (id) scope?
      this.emit(TabsServiceEmitterNames.ACTIVATED, this.activeTab)
    } catch (err) {
      this.log.error('Error activating tab:', err)
    }
  }

  /**
   * Reorders a tab to a new position in the tab strip.
   * Updates both the in-memory tabs array and persists the new order to storage.
   *
   * @param tabId The ID of the tab to reorder
   * @param newIndex The target index position (0-based)
   */
  async reorderTab(tabId: string, newIndex: number) {
    try {
      this.log.debug(`Reordering tab ${tabId} to index ${newIndex}`)

      const currentIndex = this.tabs.findIndex((tab) => tab.id === tabId)
      if (currentIndex === -1) {
        this.log.warn(`Tab with id "${tabId}" not found for reordering`)
        return
      }

      // Clamp newIndex to valid range
      newIndex = Math.max(0, Math.min(newIndex, this.tabs.length - 1))

      // Don't reorder if already in the correct position
      if (currentIndex === newIndex) {
        return
      }

      const newTabs = [...this.tabs]
      const [movedTab] = newTabs.splice(currentIndex, 1)
      newTabs.splice(newIndex, 0, movedTab)

      this.tabs = newTabs

      newTabs.forEach((tab, index) => (tab.index = index))

      // Update all tabs with error handling for race conditions
      const updateResults = await Promise.allSettled(
        newTabs.map((tab) => this.update(tab.id, { index: tab.index }))
      )

      // Log any failures but don't block the reorder operation
      updateResults.forEach((result, idx) => {
        if (result.status === 'rejected') {
          this.log.warn(`Failed to update index for tab ${newTabs[idx].id}:`, result.reason)
        }
      })

      this.emit(TabsServiceEmitterNames.REORDERED, { tabId, oldIndex: currentIndex, newIndex })
      this.log.debug(`Successfully reordered tab ${tabId} from ${currentIndex} to ${newIndex}`)
    } catch (error) {
      this.log.error('Error reordering tab:', error)
    }
  }

  /**
   * Pin a tab, keeping its current position
   * @param tabId The ID of the tab to pin
   */
  async pinTab(tabId: string) {
    try {
      this.log.debug(`Pinning tab ${tabId}`)

      const tab = this.tabs.find((t) => t.id === tabId)
      if (!tab) {
        this.log.warn(`Tab with id "${tabId}" not found for pinning`)
        return
      }

      if (tab.pinned) {
        this.log.debug(`Tab ${tabId} is already pinned`)
        return
      }

      // Update the tab's pinned state
      tab.pinned = true
      tab.syncSiteLock()
      await this.update(tabId, { pinned: true })

      this.log.debug(`Successfully pinned tab ${tabId}`)
    } catch (error) {
      this.log.error('Error pinning tab:', error)
    }
  }

  /**
   * Unpin a tab, keeping its current position
   * @param tabId The ID of the tab to unpin
   */
  async unpinTab(tabId: string) {
    try {
      this.log.debug(`Unpinning tab ${tabId}`)

      const tab = this.tabs.find((t) => t.id === tabId)
      if (!tab) {
        this.log.warn(`Tab with id "${tabId}" not found for unpinning`)
        return
      }

      if (!tab.pinned) {
        this.log.debug(`Tab ${tabId} is already unpinned`)
        return
      }

      // Update the tab's pinned state
      tab.pinned = false
      tab.syncSiteLock()
      await this.update(tabId, { pinned: false })

      this.log.debug(`Successfully unpinned tab ${tabId}`)
    } catch (error) {
      this.log.error('Error unpinning tab:', error)
    }
  }

  async renameTab(tabId: string, customTitle: string) {
    try {
      const tab = this.tabs.find((t) => t.id === tabId)
      if (!tab) {
        this.log.warn(`Tab with id "${tabId}" not found for renaming`)
        return
      }
      const clean = customTitle.trim().slice(0, 80)
      tab.customTitle = clean
      await this.update(tabId, { customTitle: clean })
      this.log.debug(`Renamed tab ${tabId} to "${clean}"`)
    } catch (error) {
      this.log.error('Error renaming tab:', error)
    }
  }

  async openNewTabPage() {
    const scope = this.workspaceVisibilityProvider?.getActiveWorkspaceId() ?? ''
    try {
      return await this.newTabBurstGuard(scope, async () => {
        const prepared = this.viewManager.takePreparedNotebook()
        if (!prepared) {
          return await this.create('surf://surf/notebook')
        }

        return await this.createWithView(prepared, { activate: true })
      })
    } catch (error) {
      this.log.error('Error opening new tab page:', error)
    }
  }

  async createResourceTab(resourceId: string, opts?: Partial<CreateTabOptions>) {
    this.log.debug('Creating new resource tab')
    const tab = await this.create(`surf://surf/resource/${resourceId}`, opts)
    return tab
  }

  async changeActiveTabURL(url: string, opts?: Partial<CreateTabOptions>) {
    try {
      this.log.debug('Replacing active tab with new URL:', url)
      const activeTab = this.activeTabValue

      if (!activeTab) {
        this.log.warn('No active tab found to replace URL')
        return
      }

      // Pinned and collection-site tabs never leave their site: open other targets in a new tab.
      if (activeTab.view.leavesLockedSite(url)) {
        return this.create(url, { ...opts, active: true, activate: true })
      }

      if (!activeTab.view.webContents) {
        this.log.warn('Active tab has no webContents to load URL')
        return
      }

      await activeTab.view.webContents.loadURL(url, true)
      for (const listener of this.manualNavigateListeners) {
        listener(activeTab.id, url)
      }

      if (opts?.selectionHighlight) {
        activeTab.view.highlightSelection(opts.selectionHighlight)
      }

      if (opts?.active) {
        this.setActiveTab(activeTab.id)
      } else if (opts?.activate) {
        this.activateTab(activeTab.id)
      }

      return activeTab
    } catch (error) {
      this.log.error('Error changing active tab URL:', error)
    }
  }

  get recentlyClosedTabs() {
    return this.closedTabs.store
  }

  get recentlyClosedTabsValue(): KVTabItem[] {
    return this.closedTabs.tabs.slice(0, 15)
  }

  async reopenClosedTabAt(index: number) {
    try {
      const tabData = this.closedTabs.removeAt(index)
      if (!tabData) return
      const tab = this.itemToTabItem(tabData, true)
      if (!tab) return
      this.tabs = [...this.tabs, tab]
      this.setActiveTab(tab.id, true)
    } catch (error) {
      this.log.error('Error reopening closed tab at index:', error)
    }
  }

  async reopenLastClosed() {
    try {
      const tabData = this.closedTabs.pop()
      if (tabData) {
        this.log.debug('Opening previously closed tab')

        const tab = this.itemToTabItem(tabData, true)
        if (!tab) {
          this.log.error('Failed to convert closed tab data to tab item:', tabData)
          return
        }

        this.tabs = [...this.tabs, tab]
        this.setActiveTab(tab.id, true)
      }
    } catch (error) {
      this.log.error('Error reopening last closed tab:', error)
    }
  }

  /** Read-only local diagnostics; no polling, page inspection or discard actions. */
  getTabLifecycleSnapshot() {
    const now = performance.now()
    const shared = this.getSharedTabProtectionState()

    return this.tabs.map((tab) => ({
      tabId: tab.id,
      sleeping: tab.sleeping,
      ...inspectTabLifecycle(
        this.lifecycle.activity(tab.id, now),
        this.buildTabProtection(tab, shared)
      )
    }))
  }

  getTabByViewId(viewId: string): TabItem | null {
    const tab = this.tabs.find((t) => t.view.id === viewId) || null
    return tab
  }

  findTabByURL(url: string): TabItem | null {
    const tab = this.tabs.find((t) => t.view.urlValue === url) || null
    return tab
  }

  onDestroy() {
    this.log.debug('Destroying TabsService')
    if (this.sleepSweepTimer !== null) {
      clearInterval(this.sleepSweepTimer)
      this.sleepSweepTimer = null
    }
    this.lifecycle.clear()
    this.unsubs.forEach((unsub) => unsub())
  }

  static provide(viewManager?: ViewManager): TabsService {
    TabsService.self = new TabsService(viewManager)
    return TabsService.self
  }

  static useTabs(): TabsService {
    return TabsService.self
  }
}

export const createTabsService = (viewManager?: ViewManager) => TabsService.provide(viewManager)
export const useTabs = () => TabsService.useTabs()
