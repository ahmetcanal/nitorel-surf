import type {
  EditablePrompt,
  ElectronAppInfo,
  RightSidebarTab,
  UserConfig,
  UserSettings,
  DownloadDoneMessage,
  DownloadRequestMessage,
  DownloadUpdatedMessage,
  SFFSResource,
  SettingsWindowTab,
  BrowserType,
  WebContentsViewEvent,
  WebContentsViewManagerActionEvent,
  WebContentsViewActionEvent,
  ControlWindow
} from '@deta/types'
import { createIPCService, type IPCEvent } from './ipc'

export const ipcService = createIPCService()

export interface AdblockerStateChange {
  partition: string
  state: boolean
}

export interface BrowserFocusChange {
  state: 'focused' | 'unfocused'
}

export type NewWindowRequestSource =
  | 'guest-window-open'
  | 'site-lock-navigation'
  | 'main-will-navigate'
  | 'context-menu'
  | 'app-menu'
  | 'local-document'
  | 'unknown'

export interface NewWindowRequest {
  url: string
  disposition?: Electron.HandlerDetails['disposition']
  webContentsId?: number
  source?: NewWindowRequestSource
}

export interface OpenURL {
  url: string
  active: boolean
  scopeId?: string
}

export interface GetAdblockerState extends IPCEvent {
  payload: string
  output: boolean
}

export interface CaptureWebContents extends IPCEvent {
  payload: void
  output: string | null
}

export interface ShowOpenDialog extends IPCEvent {
  payload: Electron.OpenDialogOptions
  output: string[] | null
}

export interface GetUserConfig extends IPCEvent {
  payload: void
  output: UserConfig
}

export interface StartDrag {
  resourceId: string
  filePath: string
  fileType: string
}

export interface GetAppInfo extends IPCEvent {
  payload: void
  output: ElectronAppInfo
}

export interface InterceptRequestHeaders extends IPCEvent {
  payload: {
    urls: string[]
    partition: string
  }
  output: {
    url: string
    headers: Record<string, string>
  }
}

export interface ScreenshotPage extends IPCEvent {
  payload: { x: number; y: number; width: number; height: number }
  output: string
}

export interface WebviewReadResourceData extends IPCEvent {
  payload: { token: string; resourceId: string }
  output: Uint8Array
}

export interface TokenCreate extends IPCEvent {
  payload: any
  output: string
}

export interface DefaultBrowserCheck extends IPCEvent {
  payload: void
  output: boolean
}

export type NitorelAccountState =
  | { signedIn: false }
  | { signedIn: true; email: string; name: string }

export interface NitorelAccountGet extends IPCEvent {
  payload: void
  output: NitorelAccountState
}

export interface NitorelSignIn extends IPCEvent {
  payload: void
  output: NitorelAccountState | { error: string }
}

export interface NitorelSignOut extends IPCEvent {
  payload: void
  output: NitorelAccountState
}

export interface NitorelSyncRequestPayload {
  method: 'GET' | 'PUT' | 'DELETE'
  endpoint: 'files' | 'file'
  path?: string
  cursor?: string
  body?: string
  ifMatch?: string
  ifNoneMatch?: '*'
}

export interface NitorelSync extends IPCEvent {
  payload: NitorelSyncRequestPayload
  output: { status: number; etag: string | null; body: string }
}

export interface NitorelClipperSettings {
  marks: boolean
  vault: boolean
  local: boolean
  localFolder: string
  frontmatter: boolean
  tags: string
}

export interface NitorelClipOutcome {
  ok: boolean
  title: string
  results: { target: 'marks' | 'vault' | 'local'; ok: boolean; text: string }[]
}

export interface NitorelClip extends IPCEvent {
  payload: void
  output: NitorelClipOutcome
}

export interface NitorelClipperSettingsGet extends IPCEvent {
  payload: void
  output: NitorelClipperSettings
}

export interface NitorelClipperSettingsSet extends IPCEvent {
  payload: Partial<NitorelClipperSettings>
  output: NitorelClipperSettings
}

export interface NitorelClipPickFolder extends IPCEvent {
  payload: void
  output: NitorelClipperSettings
}

export interface ClipboardWriteText extends IPCEvent {
  payload: string
  output: void
}

export interface ClipboardReadText extends IPCEvent {
  payload: void
  output: string
}

export interface NitorelClipOpenFolder extends IPCEvent {
  payload: void
  output: void
}

export type NitorelCaptureTarget = 'dump' | 'marks' | 'day'

export type NitorelCaptureResult =
  | { ok: true; status: 'saved' | 'duplicate' | 'queued' }
  | { ok: false; reason: 'signed-out' | 'failed'; detail?: string }

export interface NitorelCapture extends IPCEvent {
  payload: { target: NitorelCaptureTarget; text: string; list?: string }
  output: NitorelCaptureResult
}

export type NitorelDumpOptionsResult =
  | { ok: true; lists: string[] }
  | { ok: false; reason: 'signed-out' | 'failed' }

export interface NitorelDumpOptions extends IPCEvent {
  payload: void
  output: NitorelDumpOptionsResult
}

export type NitorelDumpNote = { id: string; text: string; createdAt: number; done: boolean }

export type NitorelDumpSharedList = { id: string; name: string }

export type NitorelDumpSharedListsResult =
  | { ok: true; lists: NitorelDumpSharedList[] }
  | { ok: false; reason: 'signed-out' | 'failed' }

export interface NitorelDumpSharedLists extends IPCEvent {
  payload: void
  output: NitorelDumpSharedListsResult
}

export interface NitorelDumpSharedAdd extends IPCEvent {
  payload: { shared: string; id: string; text: string }
  output: 'ok' | 'signed-out' | 'failed'
}

export type NitorelDumpNotesResult =
  | { ok: true; revision: string | null; count: number; notes: NitorelDumpNote[]; name?: string }
  | { ok: true; unchanged: true }
  | { ok: false; reason: 'signed-out' | 'gone' | 'failed' }

/**
 * The notes of one Dump list; an empty name is the inbox. `shared` reads a shared list by id
 * instead, and `known` is the revision the caller already shows.
 */
export interface NitorelDumpNotes extends IPCEvent {
  payload: { list: string; shared?: string; known?: string }
  output: NitorelDumpNotesResult
}

export interface NitorelDumpNoteDone extends IPCEvent {
  payload: { list: string; shared?: string; id: string; done: boolean; revision: string }
  output: 'ok' | 'conflict' | 'signed-out' | 'failed'
}

export type NitorelAgendaTask = {
  id: string
  project_id: string
  project: string
  title: string
  due_date: string | null
  done: boolean
}

export type NitorelAgendaProject = { id: string; title: string }

export type NitorelAgendaResult =
  | { ok: true; version: number; tasks: NitorelAgendaTask[]; projects: NitorelAgendaProject[] }
  | { ok: false; reason: 'signed-out' | 'disabled' | 'failed' }

export interface NitorelMarksAgenda extends IPCEvent {
  payload: void
  output: NitorelAgendaResult
}

export interface NitorelMarksTaskDone extends IPCEvent {
  payload: { version: number; project_id: string; id: string; done: boolean }
  output: 'ok' | 'conflict' | 'signed-out' | 'failed'
}

export interface NitorelMarksProjectCreate extends IPCEvent {
  payload: { version: number; title: string; due_date: string | null }
  output: 'ok' | 'conflict' | 'plan-limit' | 'signed-out' | 'failed'
}

export interface NitorelMarksTaskCreate extends IPCEvent {
  payload: { version: number; project_id: string; title: string; due_date: string | null }
  output: 'ok' | 'conflict' | 'signed-out' | 'failed'
}

export type NitorelMarksCollection = {
  id: string
  name: string
  parentId: string | null
  color: string | null
}

export type NitorelMarksBookmarkItem = {
  id: string
  url: string
  title: string
  note: string
  collectionId: string | null
  tags: string[]
  favorite: boolean
  read: boolean
  readLater: boolean
  archived: boolean
}

export type NitorelMarksLibraryResult =
  | {
      ok: true
      revision: number
      count: number
      management: boolean
      collections: NitorelMarksCollection[]
      items: NitorelMarksBookmarkItem[]
    }
  | {
      ok: false
      reason: 'signed-out' | 'unavailable' | 'failed'
      detail?: string
    }

export interface NitorelMarksLibrary extends IPCEvent {
  payload: { collection?: string; q?: string; offset?: number } | void
  output: NitorelMarksLibraryResult
}

export interface NitorelMarksCollectionCreate extends IPCEvent {
  payload: { revision: number; name: string; parentId?: string | null; color?: string }
  output:
    | { ok: true; revision: number }
    | { ok: false; reason: 'signed-out' | 'conflict' | 'failed'; detail?: string }
}

export interface NitorelMarksCollectionEdit extends IPCEvent {
  payload: { revision: number; id: string; name: string; parentId?: string | null; color?: string }
  output:
    | { ok: true; revision: number }
    | { ok: false; reason: 'signed-out' | 'conflict' | 'failed'; detail?: string }
}

export interface NitorelMarksSaveToCollection extends IPCEvent {
  payload: { url: string; title?: string; note?: string; collectionId: string }
  output: NitorelSelectionSaveMarksResult
}

export type SurfCollectionColor = 'amber' | 'teal' | 'violet' | 'rose' | 'ink'

export type SurfCollection = {
  id: string
  name: string
  parentId: string | null
  color: SurfCollectionColor
  createdAt: string
}

export type SurfCollectionItem = {
  id: string
  collectionId: string | null
  url: string
  title: string
  addedAt: string
}

export type SurfCollectionsSnapshot = {
  version: 1
  collections: SurfCollection[]
  items: SurfCollectionItem[]
  selectedCollectionId: string | null
}

export type SurfCollectionsMutation =
  | {
      type: 'create-collection'
      name: string
      parentId?: string | null
      color?: SurfCollectionColor
    }
  | {
      type: 'edit-collection'
      id: string
      name?: string
      parentId?: string | null
      color?: SurfCollectionColor
    }
  | {
      type: 'delete-collection'
      id: string
    }
  | {
      type: 'add-links'
      collectionId: string | null
      links: Array<{ url: string; title?: string }>
    }
  | {
      type: 'edit-link'
      itemId: string
      title?: string
      url?: string
      collectionId?: string | null
    }
  | {
      type: 'remove-link'
      itemId: string
    }
  | {
      type: 'select-collection'
      collectionId: string | null
    }

export type SurfCollectionsMutationResult =
  | {
      ok: true
      snapshot: SurfCollectionsSnapshot
      collectionId?: string
      addedCount?: number
      duplicateCount?: number
    }
  | { ok: false; error: string }

export interface SurfCollectionsGet extends IPCEvent {
  payload: void
  output: SurfCollectionsSnapshot
}

export interface SurfCollectionsMutate extends IPCEvent {
  payload: SurfCollectionsMutation
  output: SurfCollectionsMutationResult
}

export type NitorelSelectionLocation = {
  exact: string
  prefix: string
  suffix: string
  unambiguous: boolean
}

export type NitorelSelectionSaveMarksResult =
  | {
      ok: true
      status: 'saved' | 'duplicate' | 'queued'
      bookmarkId: string
      targetKind: 'collection' | 'inbox'
      collectionId: string | null
      collectionName?: string
      warning?: 'collection_assign_failed'
    }
  | { ok: false; reason: 'signed-out' | 'failed'; detail?: string }

export interface NitorelSelectionSaveDump extends IPCEvent {
  payload: { quote: string; title: string; url: string; operationId: string }
  output: NitorelCaptureResult
}

export interface NitorelSelectionSaveMarks extends IPCEvent {
  payload: {
    quote: string
    title: string
    url: string
    comment?: string
    collectionId?: string | null
    location?: NitorelSelectionLocation | null
    operationId: string
  }
  output: NitorelSelectionSaveMarksResult
}

export type SelectionOverlayPayload =
  | {
      visible: false
      token: string
    }
  | {
      visible: true
      token: string
      mode: 'toolbar' | 'preview'
      viewId: string
      quote: string
      title: string
      url: string
      location?: NitorelSelectionLocation | null
      preferredCollectionId?: string | null
    }

export type SelectionOverlayActionPayload =
  | { type: 'ready'; token: string }
  | { type: 'open-preview'; token: string }
  | { type: 'close'; token: string; restoreFocus?: boolean }
  | { type: 'open-profile'; token: string }
  | { type: 'saved-marks'; token: string; collectionId: string | null; bookmarkId: string }

/** Copies the live selection of the page the selection toolbar belongs to. */
export interface SelectionOverlayCopy extends IPCEvent {
  payload: { viewId: string }
  output: boolean
}

export type PageMenuIcon =
  | 'add'
  | 'arrow.left'
  | 'arrow.right'
  | 'book'
  | 'bookmark'
  | 'check'
  | 'code'
  | 'copy'
  | 'download'
  | 'edit'
  | 'eye'
  | 'file'
  | 'language'
  | 'line-height'
  | 'link'
  | 'list-add'
  | 'marker'
  | 'message-forward'
  | 'reload'
  | 'save'
  | 'search'
  | 'sidebar.right'
  | 'sparkles'

export type PageMenuEntry =
  | { type: 'separator' }
  | {
      type: 'item'
      id: string
      label: string
      icon?: PageMenuIcon
      hint?: string
      disabled?: boolean
    }
  | { type: 'submenu'; label: string; icon?: PageMenuIcon; items: PageMenuEntry[] }

export type PageMenuPayload =
  | { visible: false; token: string }
  | { visible: true; token: string; x: number; y: number; entries: PageMenuEntry[] }

export type PageMenuActionPayload =
  | { type: 'ready' }
  | { type: 'close'; token: string }
  | { type: 'select'; token: string; id: string }

export type SpaceBasicData = {
  id: string
  name: string
  pinned: boolean
  linked: boolean
}

export type UpdateViewBounds = {
  viewId: string
  bounds: Electron.Rectangle
}

export type ClearBrowsingDataPayload = {
  cache?: boolean
  cookies?: boolean
  siteStorage?: boolean
  permissions?: boolean
}

export type StoredPermissionEntry = {
  sessionId: string
  origin: string
  permission: string
  allowed: boolean
}

export type TrackedDownloadEntry = {
  id: string
  filename: string
  url: string
  mimeType: string
  savePath: string
  receivedBytes: number
  totalBytes: number
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted'
  isPaused?: boolean
  canResume?: boolean
  startTime: number
  endTime?: number
}

export type ReaderModeToggleOutput =
  | { ok: true; active: boolean }
  | { ok: false; reason: 'unsupported' | 'empty' | 'error' }

export interface PrivacyClearBrowsingData extends IPCEvent {
  payload: ClearBrowsingDataPayload
  output: { cleared: string[] }
}

export interface PrivacyListPermissions extends IPCEvent {
  payload: void
  output: StoredPermissionEntry[]
}

export interface PrivacyRevokePermission extends IPCEvent {
  payload: { sessionId: string; origin: string; permission: string }
  output: StoredPermissionEntry[]
}

export interface PrivacyClearAllPermissions extends IPCEvent {
  payload: void
  output: StoredPermissionEntry[]
}

export interface AdblockSiteSetExempt extends IPCEvent {
  payload: { host: string; exempt: boolean }
  output: { allowlist: string[]; host: string | null; exempt: boolean }
}

export interface DownloadsList extends IPCEvent {
  payload: void
  output: TrackedDownloadEntry[]
}

export interface DownloadActionById extends IPCEvent {
  payload: string
  output: boolean
}

export interface DownloadsClearFinished extends IPCEvent {
  payload: void
  output: TrackedDownloadEntry[]
}

export interface ToggleReaderModeActive extends IPCEvent {
  payload: void
  output: ReaderModeToggleOutput
}

export interface OpenWorkspaceSession extends IPCEvent {
  payload: { id: string; name: string; url?: string }
  output: boolean
}

export interface ResetWorkspaceSession extends IPCEvent {
  payload: { id: string; name: string }
  output: boolean
}

export interface OpenIncognitoWindow extends IPCEvent {
  payload: string | undefined
  output: boolean
}

export type CapturePageScreenshotPayload = {
  mode: 'visible' | 'full' | 'region'
  action: 'save' | 'clipboard'
  region?: { x: number; y: number; width: number; height: number }
  previewPng?: string
}

export type CapturePageScreenshotOutput = {
  ok: boolean
  mode: 'visible' | 'full' | 'region'
  action: 'save' | 'clipboard'
  filePath?: string
  error?: string
}

export interface ResolveSiteIcon extends IPCEvent {
  payload: string
  output: string | null
}

export interface CapturePageScreenshot extends IPCEvent {
  payload: CapturePageScreenshotPayload
  output: CapturePageScreenshotOutput
}

export type WebHighlightEntry = {
  id: string
  url: string
  normalizedUrl: string
  title: string
  text: string
  prefix: string
  suffix: string
  color: 'amber' | 'mint' | 'rose'
  createdAt: string
}

export type ReadingListEntryMeta = {
  id: string
  url: string
  title: string
  site: string
  author: string
  excerpt: string
  readMinutes: number
  savedAt: string
  read: boolean
}

export type SurfUpdateStatusOutput = {
  available: boolean
  current: string
  latest: string
  url: string
  notes: string
  channel?: 'pacman' | 'windows-installer' | 'macos-dmg' | 'manual'
  installHint?: string
  sha256?: string
}

export interface WebHighlightsList extends IPCEvent {
  payload: void
  output: WebHighlightEntry[]
}

export interface WebHighlightDelete extends IPCEvent {
  payload: string
  output: WebHighlightEntry[]
}

export interface WebHighlightsExportMd extends IPCEvent {
  payload: string
  output: string | null
}

export interface ReadingListList extends IPCEvent {
  payload: void
  output: ReadingListEntryMeta[]
}

export interface ReadingListSaveActive extends IPCEvent {
  payload: void
  output: ReadingListEntryMeta | null
}

export interface ReadingListOpenOffline extends IPCEvent {
  payload: string
  output: boolean
}

export interface ReadingListMutateById extends IPCEvent {
  payload: string
  output: ReadingListEntryMeta[]
}

export interface SaveTabsCollection extends IPCEvent {
  payload: { folderName: string; tabs: { url: string; title: string }[] }
  output: { folderId: string | null; linksAdded: number }
}

export type TogglePipPayload =
  | string
  | {
      viewId?: string
      action?: 'toggle' | 'focus' | 'restore'
      videoFocus?: boolean
    }
  | void

export interface TogglePipActive extends IPCEvent {
  payload: TogglePipPayload
  output: boolean
}

export interface GetSearchSuggestions extends IPCEvent {
  payload: string
  output: string[]
}

export type NitorelOpenAppPayload =
  | NitorelCaptureTarget
  | { app: NitorelCaptureTarget; target?: 'sidebar' | 'tab' }

export interface AiSummarizeKeyStatus extends IPCEvent {
  payload: void
  output: { configured: boolean; model: string }
}

export interface AiSummarizeKeySave extends IPCEvent {
  payload: string
  output: { ok: boolean; error?: string }
}

export interface AiSummarizeKeyClear extends IPCEvent {
  payload: void
  output: { ok: boolean }
}

export interface CheckSurfUpdate extends IPCEvent {
  payload: boolean | undefined
  output: SurfUpdateStatusOutput
}

const IPC_EVENTS = ipcService.registerEvents({
  // events that don't return a value
  updateTrafficLights: ipcService.addEvent<boolean>('update-traffic-lights'),
  restartApp: ipcService.addEvent<void>('restart-app'),
  startDrag: ipcService.addEvent<StartDrag>('start-drag'),
  setAdblockerState: ipcService.addEvent<AdblockerStateChange>('set-adblocker-state'),
  appReady: ipcService.addEvent<void>('app-ready'),
  localDocumentsReady: ipcService.addEvent<void>('local-documents-ready'),
  downloadRequest: ipcService.addEvent<DownloadRequestMessage>('download-request'),
  downloadUpdated: ipcService.addEvent<DownloadUpdatedMessage>('download-updated'),
  downloadDone: ipcService.addEvent<DownloadDoneMessage>('download-done'),
  updateUserConfigSettings: ipcService.addEvent<Partial<UserSettings>>(
    'store-user-config-settings'
  ),
  updateUserConfig: ipcService.addEvent<Partial<UserConfig>>('store-user-config'),
  userConfigSettingsChange: ipcService.addEvent<UserSettings>('user-config-settings-change'),
  updateInitializedTabs: ipcService.addEvent<boolean>('update-initialized-tabs'),
  useAsDefaultBrowser: ipcService.addEvent<void>('use-as-default-browser'),
  setPrompts: ipcService.addEvent<EditablePrompt[]>('set-prompts'),
  requestPrompts: ipcService.addEvent<void>('request-prompts'),
  resetPrompt: ipcService.addEvent<string>('reset-prompt'),
  updatePrompt: ipcService.addEvent<Pick<EditablePrompt, 'id' | 'content'>>('update-prompt'),
  openCheatSheet: ipcService.addEvent<void>('open-cheat-sheet'),
  openChangelog: ipcService.addEvent<void>('open-changelog'),
  openShortcutsPage: ipcService.addEvent<void>('open-shortcuts-page'),
  openInvitePage: ipcService.addEvent<void>('open-invite-page'),
  openFeedbackPage: ipcService.addEvent<void>('open-feedback-page'),
  openWelcomePage: ipcService.addEvent<void>('open-welcome-page'),
  openImporter: ipcService.addEvent<void>('open-importer'),
  browserFocusChange: ipcService.addEvent<BrowserFocusChange>('browser-focus-change'),
  adBlockerStateChange: ipcService.addEvent<AdblockerStateChange>('adblocker-state-change'),
  toggleSidebar: ipcService.addEvent<boolean | undefined>('toggle-sidebar'),
  toggleNotebookSidebar: ipcService.addEvent<{ open: boolean }>('toggle-notebook-sidebar'),
  toggleTabsPosition: ipcService.addEvent<void>('toggle-tabs-position'),
  toggleTheme: ipcService.addEvent<void>('toggle-theme'),
  copyActiveTabUrl: ipcService.addEvent<void>('copy-active-tab-url'),
  findInPage: ipcService.addEvent<void>('find-in-page'),
  printActivePage: ipcService.addEvent<void>('print-active-page'),
  pageZoom: ipcService.addEvent<'in' | 'out' | 'reset'>('page-zoom'),
  openAgenda: ipcService.addEvent<void>('open-agenda'),
  openInSidebar: ipcService.addEvent<string>('open-in-sidebar'),
  createNewTab: ipcService.addEvent<void>('create-new-tab'),
  closeActiveTab: ipcService.addEvent<void>('close-active-tab'),
  openOasis: ipcService.addEvent<void>('open-oasis'),
  startScreenshotPicker: ipcService.addEvent<void>('start-screenshot-picker'),
  toggleRightSidebar: ipcService.addEvent<void>('toggle-right-sidebar'),
  toggleRightSidebarTab: ipcService.addEvent<RightSidebarTab>('toggle-right-sidebar-tab'),
  reloadActiveTab: ipcService.addEvent<boolean>('reload-active-tab'),
  openDevTools: ipcService.addEvent<void>('open-dev-tools'),
  trackpadScrollStart: ipcService.addEvent<void>('trackpad-scroll-start'),
  trackpadScrollStop: ipcService.addEvent<void>('trackpad-scroll-stop'),
  newWindowRequest: ipcService.addEvent<NewWindowRequest>('new-window-request'),
  openURL: ipcService.addEvent<OpenURL>('open-url'),
  openHistory: ipcService.addEvent<void>('open-history'),
  openDownloads: ipcService.addEvent<void>('open-downloads'),
  openTabSearch: ipcService.addEvent<void>('open-tab-search'),
  openCommandPalette: ipcService.addEvent<void>('open-command-palette'),
  openReadingList: ipcService.addEvent<void>('open-reading-list'),
  openGlance: ipcService.addEvent<string>('open-glance'),
  toggleCompactMode: ipcService.addEvent<void>('toggle-compact-mode'),
  zenModeToggle: ipcService.addEvent<void>('zen-mode-toggle'),
  zenModeExit: ipcService.addEvent<void>('zen-mode-exit'),
  zenModeChanged: ipcService.addEvent<boolean>('zen-mode-changed'),
  toggleSplitView: ipcService.addEvent<void>('toggle-split-view'),
  switchWorkspaceIndex: ipcService.addEvent<number>('switch-workspace-index'),
  controlWindow: ipcService.addEvent<ControlWindow>('control-window'),
  openSettings: ipcService.addEvent<SettingsWindowTab | undefined>('open-settings'),
  openResourceLocally: ipcService.addEvent<string>('open-resource-locally'),
  exportResource: ipcService.addEvent<string>('export-resource'),
  showAppMenuPopup: ipcService.addEvent<void>('show-app-menu-popup'),
  resetBackgroundImage: ipcService.addEvent<void>('reset-background-image'),
  importedFiles: ipcService.addEvent<string[]>('imported-files'),
  importBrowserHistory: ipcService.addEvent<BrowserType>('import-browser-history'),
  importBrowserBookmarks: ipcService.addEvent<BrowserType>('import-browser-bookmarks'),
  setSurfBackendHealth: ipcService.addEvent<boolean>('set-surf-backend-health'),
  setActiveTabWebContentsId: ipcService.addEvent<number>('set-active-tab-webcontents-id'),
  closeTabWebContentsId: ipcService.addEvent<number>('close-tab-webcontents-id'),
  saveLink: ipcService.addEvent<{ url: string; spaceId?: string }>('save-link'),
  updateSpacesList: ipcService.addEvent<SpaceBasicData[]>('update-spaces-list'),
  setupVerificationCode: ipcService.addEvent<string>('setup-verification-code'),
  webContentsViewEvent: ipcService.addEvent<WebContentsViewEvent>('webcontentsview-event'),
  focusMainRenderer: ipcService.addEvent<void>('focus-main-renderer'),
  extensionModeChange: ipcService.addEvent<'horizontal' | 'vertical'>('extension-mode-change'),
  updateViewBounds: ipcService.addEvent<UpdateViewBounds>('update-view-bounds'),

  // events that return a value
  getAdblockerState: ipcService.addEventWithReturn<GetAdblockerState>('get-adblocker-state'),
  captureWebContents: ipcService.addEventWithReturn<CaptureWebContents>('capture-web-contents'),
  getUserConfig: ipcService.addEventWithReturn<GetUserConfig>('get-user-config'),
  getAppInfo: ipcService.addEventWithReturn<GetAppInfo>('get-app-info'),
  interceptRequestHeaders: ipcService.addEventWithReturn<InterceptRequestHeaders>(
    'intercept-request-headers'
  ),
  screenshotPage: ipcService.addEventWithReturn<ScreenshotPage>('screenshot-page'),
  tokenCreate: ipcService.addEventWithReturn<TokenCreate>('token-create'),
  webviewReadResourceData: ipcService.addEventWithReturn<WebviewReadResourceData>(
    'webview-read-resource-data'
  ),
  isDefaultBrowser: ipcService.addEventWithReturn<DefaultBrowserCheck>('is-default-browser'),
  nitorelAccountGet: ipcService.addEventWithReturn<NitorelAccountGet>('nitorel-account-get'),
  nitorelSignIn: ipcService.addEventWithReturn<NitorelSignIn>('nitorel-sign-in'),
  nitorelSignOut: ipcService.addEventWithReturn<NitorelSignOut>('nitorel-sign-out'),
  nitorelSync: ipcService.addEventWithReturn<NitorelSync>('nitorel-sync'),
  nitorelCapture: ipcService.addEventWithReturn<NitorelCapture>('nitorel-capture'),
  nitorelDumpOptions: ipcService.addEventWithReturn<NitorelDumpOptions>('nitorel-dump-options'),
  nitorelDumpNotes: ipcService.addEventWithReturn<NitorelDumpNotes>('nitorel-dump-notes'),
  nitorelDumpSharedLists: ipcService.addEventWithReturn<NitorelDumpSharedLists>(
    'nitorel-dump-shared-lists'
  ),
  nitorelDumpSharedAdd:
    ipcService.addEventWithReturn<NitorelDumpSharedAdd>('nitorel-dump-shared-add'),
  nitorelDumpNoteDone: ipcService.addEventWithReturn<NitorelDumpNoteDone>('nitorel-dump-note-done'),
  nitorelOpenApp: ipcService.addEvent<NitorelOpenAppPayload>('nitorel-open-app'),
  nitorelMarksAgenda: ipcService.addEventWithReturn<NitorelMarksAgenda>('nitorel-marks-agenda'),
  nitorelMarksProjectCreate: ipcService.addEventWithReturn<NitorelMarksProjectCreate>(
    'nitorel-marks-project-create'
  ),
  nitorelMarksTaskDone:
    ipcService.addEventWithReturn<NitorelMarksTaskDone>('nitorel-marks-task-done'),
  nitorelMarksTaskCreate: ipcService.addEventWithReturn<NitorelMarksTaskCreate>(
    'nitorel-marks-task-create'
  ),
  nitorelMarksLibrary: ipcService.addEventWithReturn<NitorelMarksLibrary>('nitorel-marks-library'),
  nitorelMarksCollectionCreate: ipcService.addEventWithReturn<NitorelMarksCollectionCreate>(
    'nitorel-marks-collection-create'
  ),
  nitorelMarksCollectionEdit: ipcService.addEventWithReturn<NitorelMarksCollectionEdit>(
    'nitorel-marks-collection-edit'
  ),
  nitorelMarksSaveToCollection: ipcService.addEventWithReturn<NitorelMarksSaveToCollection>(
    'nitorel-marks-save-to-collection'
  ),
  surfCollectionsGet: ipcService.addEventWithReturn<SurfCollectionsGet>('surf-collections-get'),
  surfCollectionsMutate:
    ipcService.addEventWithReturn<SurfCollectionsMutate>('surf-collections-mutate'),
  surfCollectionsChanged: ipcService.addEvent<SurfCollectionsSnapshot>('surf-collections-changed'),
  nitorelSelectionSaveDump: ipcService.addEventWithReturn<NitorelSelectionSaveDump>(
    'nitorel-selection-save-dump'
  ),
  nitorelSelectionSaveMarks: ipcService.addEventWithReturn<NitorelSelectionSaveMarks>(
    'nitorel-selection-save-marks'
  ),
  selectionOverlayUpdate: ipcService.addEvent<SelectionOverlayPayload>('selection-overlay-update'),
  selectionOverlayCopy:
    ipcService.addEventWithReturn<SelectionOverlayCopy>('selection-overlay-copy'),
  pageMenuUpdate: ipcService.addEvent<PageMenuPayload>('page-menu-update'),
  pageMenuAction: ipcService.addEvent<PageMenuActionPayload>('page-menu-action'),
  selectionOverlayAction: ipcService.addEvent<SelectionOverlayActionPayload>(
    'selection-overlay-action'
  ),
  clipboardWriteText: ipcService.addEventWithReturn<ClipboardWriteText>('clipboard-write-text'),
  clipboardReadText: ipcService.addEventWithReturn<ClipboardReadText>('clipboard-read-text'),
  nitorelClip: ipcService.addEventWithReturn<NitorelClip>('nitorel-clip'),
  nitorelClipperSettingsGet: ipcService.addEventWithReturn<NitorelClipperSettingsGet>(
    'nitorel-clipper-settings-get'
  ),
  nitorelClipperSettingsSet: ipcService.addEventWithReturn<NitorelClipperSettingsSet>(
    'nitorel-clipper-settings-set'
  ),
  nitorelClipPickFolder: ipcService.addEventWithReturn<NitorelClipPickFolder>(
    'nitorel-clip-pick-folder'
  ),
  nitorelClipOpenFolder: ipcService.addEventWithReturn<NitorelClipOpenFolder>(
    'nitorel-clip-open-folder'
  ),
  showOpenDialog: ipcService.addEventWithReturn<ShowOpenDialog>('show-open-dialog'),

  privacyClearBrowsingData: ipcService.addEventWithReturn<PrivacyClearBrowsingData>(
    'privacy-clear-browsing-data'
  ),
  privacyListPermissions: ipcService.addEventWithReturn<PrivacyListPermissions>(
    'privacy-list-permissions'
  ),
  privacyRevokePermission: ipcService.addEventWithReturn<PrivacyRevokePermission>(
    'privacy-revoke-permission'
  ),
  privacyClearAllPermissions: ipcService.addEventWithReturn<PrivacyClearAllPermissions>(
    'privacy-clear-all-permissions'
  ),
  adblockSiteSetExempt:
    ipcService.addEventWithReturn<AdblockSiteSetExempt>('adblock-site-set-exempt'),
  downloadsList: ipcService.addEventWithReturn<DownloadsList>('downloads-list'),
  downloadCancel: ipcService.addEventWithReturn<DownloadActionById>('download-cancel'),
  downloadPause: ipcService.addEventWithReturn<DownloadActionById>('download-pause'),
  downloadResume: ipcService.addEventWithReturn<DownloadActionById>('download-resume'),
  downloadRetry: ipcService.addEventWithReturn<DownloadActionById>('download-retry'),
  downloadShowInFolder:
    ipcService.addEventWithReturn<DownloadActionById>('download-show-in-folder'),
  downloadOpenFile: ipcService.addEventWithReturn<DownloadActionById>('download-open-file'),
  downloadsClearFinished: ipcService.addEventWithReturn<DownloadsClearFinished>(
    'downloads-clear-finished'
  ),
  toggleReaderModeActive: ipcService.addEventWithReturn<ToggleReaderModeActive>(
    'toggle-reader-mode-active'
  ),
  openWorkspaceSession:
    ipcService.addEventWithReturn<OpenWorkspaceSession>('open-workspace-session'),
  resetWorkspaceSession:
    ipcService.addEventWithReturn<ResetWorkspaceSession>('reset-workspace-session'),
  openIncognitoWindow: ipcService.addEventWithReturn<OpenIncognitoWindow>('open-incognito-window'),
  resolveSiteIcon: ipcService.addEventWithReturn<ResolveSiteIcon>('resolve-site-icon'),
  capturePageScreenshot:
    ipcService.addEventWithReturn<CapturePageScreenshot>('capture-page-screenshot'),
  webHighlightsList: ipcService.addEventWithReturn<WebHighlightsList>('web-highlights-list'),
  webHighlightDelete: ipcService.addEventWithReturn<WebHighlightDelete>('web-highlight-delete'),
  webHighlightsExportMd: ipcService.addEventWithReturn<WebHighlightsExportMd>(
    'web-highlights-export-md'
  ),
  readingListList: ipcService.addEventWithReturn<ReadingListList>('reading-list-list'),
  readingListSaveActive: ipcService.addEventWithReturn<ReadingListSaveActive>(
    'reading-list-save-active'
  ),
  readingListOpenOffline: ipcService.addEventWithReturn<ReadingListOpenOffline>(
    'reading-list-open-offline'
  ),
  readingListToggleRead: ipcService.addEventWithReturn<ReadingListMutateById>(
    'reading-list-toggle-read'
  ),
  readingListDelete: ipcService.addEventWithReturn<ReadingListMutateById>('reading-list-delete'),
  saveTabsCollection: ipcService.addEventWithReturn<SaveTabsCollection>('save-tabs-collection'),
  togglePipActive: ipcService.addEventWithReturn<TogglePipActive>('toggle-pip-active'),
  checkSurfUpdate: ipcService.addEventWithReturn<CheckSurfUpdate>('check-surf-update'),
  getSearchSuggestions:
    ipcService.addEventWithReturn<GetSearchSuggestions>('get-search-suggestions'),
  aiSummarizeKeyStatus:
    ipcService.addEventWithReturn<AiSummarizeKeyStatus>('ai-summarize-key-status'),
  aiSummarizeKeySave: ipcService.addEventWithReturn<AiSummarizeKeySave>('ai-summarize-key-save'),
  aiSummarizeKeyClear: ipcService.addEventWithReturn<AiSummarizeKeyClear>('ai-summarize-key-clear'),

  // WebContentsView events
  webContentsViewManagerAction: ipcService.addEventWithReturn<WebContentsViewManagerActionEvent>(
    'webcontentsview-manager-action'
  ),
  webContentsViewAction:
    ipcService.addEventWithReturn<WebContentsViewActionEvent>('webcontentsview-action')
})

export const IPC_EVENTS_MAIN = IPC_EVENTS.main
export const IPC_EVENTS_RENDERER = IPC_EVENTS.renderer
