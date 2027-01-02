import { toggleZenMode, setZenMode } from './zenMode'
import { isMac } from '@deta/utils/system'
import { app, BrowserWindow, dialog, ipcMain, session } from 'electron'
import path from 'path'
import { setAdblockerState, getAdblockerState, setAdblockSiteExempt } from './adblocker'
import {
  ensureActiveViewShown,
  getActiveViewWebContents,
  getMainWindow,
  getSurfAssistantSidebarContents,
  getSurfAssistantSourceContents,
  getViewManager,
  getWebContentsViews
} from './mainWindow'
import { readClipboardLocationText, writeClipboardText } from './clipboard'
import { getUserConfig, updateUserConfig, updateUserConfigSettings } from './config'
import { fetchSearchSuggestions } from './searchSuggestions'
import { clearGeminiApiKey, getGeminiKeyStatus, saveGeminiApiKey } from './pageSummarizer'
import {
  activateAiProfile,
  deleteAiProfile,
  fetchOpenAICompatibleModels,
  getOpenAICompatibleStatus,
  requestOpenAICompatibleChat,
  saveOpenAICompatibleConfig,
  streamOpenAICompatibleChat,
  testOpenAICompatibleConnection,
  upsertAiProfile
} from './openaiCompatibleClient'
import {
  buildMultiTabContextText,
  type CustomChatContext,
  type CustomChatMessage
} from './openaiCompatiblePolicy'
import { buildSettingsBundle, parseSettingsBundle } from './settingsBundlePolicy'
import { buildThemeBundle, parseThemeBundle } from '../shared/themePresets'
import { handleDragStart } from './drag'
import { BrowserType, ElectronAppInfo, RightSidebarTab, UserSettings } from '@deta/types'
import { getPackageRelease, getPlatform, isDefaultBrowser } from './utils'
import { resolveContainedFile } from './pathPolicy'
import { sanitizeForcedDarkOverrides } from '@deta/types'
import { syncForcedDark } from './forcedDarkMode'
import { sanitizeSiteCustomizations } from '@deta/types'
import { applySiteCustomization } from './siteCustomization'
import { isSafeResourceId } from './dragPolicy'
import { getWebRequestManager } from './webRequestManager'
import { updateTabOrientationMenuItem, refreshShortcutMenu } from './appMenu'
import { refreshSettingsWindowTitle } from './settingsWindow'
import { normalizeAppLanguage, pickLang, setAppLanguage } from '@deta/utils/i18n'
import { sanitizeShortcutOverrides } from '../shared/shortcutPolicy'
import { normalizeDeskCustomization } from '../shared/deskCustomization'
import { isDumpSharedId, sanitizeDumpListName } from './nitorelDumpPolicy'
import { handlePageMenuAction } from './pageMenu'
import { createSettingsWindow, getSettingsWindow } from './settingsWindow'

import { IPC_EVENTS_MAIN, NewWindowRequest, type SurfCollectionsSnapshot } from '@deta/services/ipc'
import {
  getSurfCollections,
  restorePortableBackup,
  restoreCloudCollections,
  mutateSurfCollections,
  saveTabsToNewCollection
} from './surfCollectionsStore'
import {
  cancelTrackedDownload,
  clearFinishedDownloads,
  exportResource,
  listTrackedDownloads,
  openResourceAsFile,
  openTrackedDownload,
  pauseTrackedDownload,
  resumeTrackedDownload,
  retryTrackedDownload,
  showTrackedDownloadInFolder,
  startTrackedDownloadDrag
} from './downloadManager'
import {
  applySpellcheckToSession,
  clearAllStoredPermissions,
  clearBrowsingData,
  clearSiteDataForOrigin,
  listStoredPermissions,
  revokeStoredPermission
} from './privacyTools'
import { createNormalBrowserWindow } from './normalWindow'
import { toggleReaderModeOnWebContents } from './readerMode'
import { normalizeGlanceUrl } from './glancePolicy'
import {
  createIncognitoWindow,
  hasWorkspaceWindow,
  isWorkspaceSessionResetting,
  resetWorkspaceSession
} from './incognitoWindow'
import {
  hydrateWorkspaceExtensions,
  installWorkspaceExtension,
  openWorkspaceExtensionPage,
  removeWorkspaceExtension
} from './workspaceExtensions'
import {
  installExtensionFromChromeWebStore,
  installExtensionFromCrxFile,
  installExtensionFromUnpackedFolder,
  listBrowserExtensions,
  openBrowserExtensionAction,
  openBrowserExtensionOptions,
  removeBrowserExtension,
  setBrowserExtensionEnabled,
  setBrowserExtensionPinned
} from './browserExtensions'
import {
  authenticateWorkspace,
  removeWorkspaceLock,
  setWorkspaceLock,
  withWorkspaceLock,
  workspaceLockBlocks,
  workspaceLockStatus
} from './workspaceLock'
import { validWorkspacePassword } from './workspaceLockPolicy'
import { isWorkspaceWebUrl, parseWorkspaceSession } from './workspaceSessionPolicy'
import { isDedicatedSessionPartition } from './workspaceSessionBoundary'
import { captureScreenshotFromWebContents } from './screenshotTool'
import { resolveSiteIcon } from './siteIconResolver'
import {
  deleteWebHighlight,
  exportUrlHighlightsMarkdown,
  listWebHighlights
} from './webHighlightsStore'
import {
  deleteReadingListItem,
  listReadingList,
  openOfflineReadingWindow,
  saveActivePageToReadingList,
  searchReadingListFullText,
  toggleReadingListRead
} from './readingListStore'
import { togglePictureInPictureOnWebContents } from './pipTool'
import { focusPipWindow, restorePipView, togglePipForView } from './pipWindow'
import { checkForSurfUpdate, downloadAndVerifyWindowsUpdate } from './updateChecker'
import { getAppMenu } from './appMenu'

import fs from 'fs/promises'
import { MAX_BACKUP_BYTES, makePortableBackup, parsePortableBackup } from './portableBackupPolicy'
import tokenManager from './token'
import {
  getAccount,
  signIn,
  signOut,
  syncRequest,
  surfStateAccountIdentity
} from './nitorelAccount'
import { normalizeSurfState, MAX_SURF_STATE_BYTES } from './surfStatePolicy'
import { surfE2ee } from './surfStateKeyStore'
import { decideAutoSync, type SyncBaseline } from './surfAutoSyncPolicy'
import { planSurfReconcile } from './surfReconcilePolicy'
import { createHash as surfIdentityHash, randomUUID as surfIdentityUUID } from 'node:crypto'
import {
  emptyIdentityMap,
  validateIdentityMap,
  extendIdentityMap,
  wireIdentityState,
  type IdentityMap
} from './surfStableIdentity'
import { planGitHubAppendMerge } from './surfAdditiveMerge'
import {
  addDumpSharedNote,
  createMarksCollection,
  createMarksProject,
  createMarksTask,
  editMarksCollection,
  getDumpCaptureOptions,
  getDumpNotes,
  getDumpSharedLists,
  getMarksAgenda,
  getMarksLibrary,
  MARKS_TASK_TITLE_MAX,
  saveLinkToMarksCollection,
  saveSelectionToMarks,
  saveToMarks,
  sendSelectionToDump,
  setDumpNoteDone,
  sendToDay,
  sendToDump,
  setMarksTaskDone
} from './nitorelBridge'
import { isNitorelApp, openNitorelApp } from './nitorelApps'
import {
  clipPageToClipboard,
  clipToMarks,
  exportHighlightsToLocalVault,
  extractPage,
  getClipperSettings,
  notifyClip,
  openClipFolder,
  setClipperLocalFolder,
  updateClipperSettings
} from './nitorelClipper'
import { updateCachedSpaces } from './spaces'
import { registerPasswordAndMigrationIpc } from './passwordAutofillController'
import { useLogScope } from '@deta/utils'
import {
  isTopFrame,
  isResourceDocument,
  isCoreDocument,
  isOverlayDocument,
  isExpectedDocument
} from './ipcSenderPolicy'
import { pathToFileURL } from 'node:url'

const log = useLogScope('IpcHandlers')
let surfAutoBaseline: SyncBaseline | null = null
let surfAutoBusy = false
let surfAutoGeneration = 0
type SurfWireState = ReturnType<typeof normalizeSurfState>
let surfLayoutLease: {
  senderId: number
  accountId: string
  generation: number
  expires: number
  remote: SurfWireState
  identities: IdentityMap
} | null = null
const surfIdentityFile = (accountId: string) =>
  path.join(
    app.getPath('userData'),
    'surf-sync-identities-' + surfIdentityHash('sha256').update(accountId).digest('hex') + '.json'
  )
const readSurfIdentities = async (accountId: string): Promise<IdentityMap> => {
  try {
    return validateIdentityMap(JSON.parse(await fs.readFile(surfIdentityFile(accountId), 'utf8')))
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return emptyIdentityMap()
    throw err
  }
}
const canonicalSurfState = async (raw: unknown, accountId: string) =>
  normalizeSurfState(
    wireIdentityState(normalizeSurfState(raw), await readSurfIdentities(accountId))
  )
let surfRepoPull: {
  generation: number
  senderId: number
  accountId: string
  before: string[]
  after: string[]
  expires: number
} | null = null
const activeSurfLayoutLease = () => {
  if (
    surfLayoutLease &&
    (surfLayoutLease.expires < Date.now() || surfLayoutLease.generation !== surfAutoGeneration)
  )
    surfLayoutLease = null
  return surfLayoutLease
}
const stopSurfAuto = () => {
  surfAutoGeneration++
  surfAutoBaseline = null
}
const surfAutoResult = (message: string) => ({ enabled: surfAutoBaseline !== null, message })

// let prompts: EditablePrompt[] = []

export function setupIpc(backendRootPath: string): void {
  setupIpcHandlers(backendRootPath)
}

// Authorize the real top frame, not merely a matching WebContents id or URL prefix.
export const validateIPCSender = (
  event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent
): boolean => {
  try {
    const frame = event.senderFrame
    if (!frame || event.sender.isDestroyed() || !isTopFrame(frame, event.sender.mainFrame))
      return false
    const mainWindow = getMainWindow()
    const settingsWindow = getSettingsWindow()
    if (mainWindow && !mainWindow.isDestroyed() && event.sender.id === mainWindow.webContents.id) {
      return isCoreDocument(frame.url)
    }
    if (
      settingsWindow &&
      !settingsWindow.isDestroyed() &&
      event.sender.id === settingsWindow.webContents.id
    ) {
      const expected =
        import.meta.env.DEV && process.env.ELECTRON_RENDERER_URL
          ? `${process.env.ELECTRON_RENDERER_URL}/Settings/settings.html`
          : pathToFileURL(
              path.join(app.getAppPath(), 'out', 'renderer', 'Settings', 'settings.html')
            ).href
      return isExpectedDocument(frame.url, expected)
    }
    if (isResourceDocument(frame.url) || isOverlayDocument(frame.url)) {
      return getWebContentsViews().some(
        (view) => !view.webContents.isDestroyed() && view.webContents.id === event.sender.id
      )
    }
    return false
  } catch {
    return false
  }
}

function setupIpcHandlers(backendRootPath: string) {
  IPC_EVENTS_MAIN.tokenCreate.handle(async (event, data) => {
    if (!validateIPCSender(event)) return null
    return tokenManager.create(data)
  })

  IPC_EVENTS_MAIN.webviewReadResourceData.handle(async (_, payload) => {
    const token = payload?.token
    const resourceId = payload?.resourceId
    if (typeof token !== 'string' || !isSafeResourceId(resourceId)) return null
    if (!tokenManager.verify(token, resourceId)) return null
    tokenManager.revoke(token)

    let fileHandle: fs.FileHandle | null = null

    try {
      const base_path = path.join(app.getPath('userData'), 'sffs_backend', 'resources')
      const resource_path = await resolveContainedFile(base_path, path.join(base_path, resourceId))
      if (!resource_path) return null
      fileHandle = await fs.open(resource_path, 'r')

      const stats = await fileHandle.stat()
      if (!stats.isFile()) return null
      const buffer = Buffer.alloc(stats.size)
      await fileHandle.read(buffer, 0, stats.size, 0)

      return buffer
    } catch (error) {
      log.log('failed to read resource file', error)
      return null
    } finally {
      if (fileHandle) {
        await fileHandle.close().catch((closeError) => {
          log.error('failed to close resource file handle', closeError)
        })
      }
    }
  })

  IPC_EVENTS_MAIN.showAppMenuPopup.on((event, _) => {
    if (!validateIPCSender(event)) return
    getAppMenu()?.popup()
  })

  IPC_EVENTS_MAIN.setAdblockerState.on(async (event, { partition, state }) => {
    if (!validateIPCSender(event) || isDedicatedSessionPartition(partition)) return

    setAdblockerState(partition, state)
  })

  IPC_EVENTS_MAIN.getAdblockerState.handle(async (event, partition) => {
    if (!validateIPCSender(event) || isDedicatedSessionPartition(partition)) return null

    return getAdblockerState(partition)
  })

  IPC_EVENTS_MAIN.captureWebContents.handle(async (event) => {
    if (!validateIPCSender(event)) return null

    const window = getMainWindow()
    if (!window) return null

    const PADDING = 40
    const rect = window.getContentBounds()
    const image = await window.webContents.capturePage({
      ...rect,
      x: 0,
      y: PADDING
    })
    return image.toDataURL()
  })

  IPC_EVENTS_MAIN.showOpenDialog.handle(async (event, options) => {
    if (!validateIPCSender(event)) return null

    const window = getMainWindow()
    if (!window) return null

    const result = await dialog.showOpenDialog(window, options)
    if (result.canceled) return null
    return result.filePaths
  })

  IPC_EVENTS_MAIN.restartApp.on((event) => {
    if (!validateIPCSender(event)) return

    app.relaunch()
    app.exit()
  })

  IPC_EVENTS_MAIN.updateTrafficLights.on((event, visible) => {
    if (!validateIPCSender(event)) return

    if (isMac()) {
      const window = getMainWindow()
      window?.setWindowButtonVisibility(visible)
    }
  })

  IPC_EVENTS_MAIN.controlWindow.on((event, action) => {
    if (!validateIPCSender(event)) return

    const window = getMainWindow()
    if (!window) return

    if (action === 'minimize') {
      window.minimize()
    } else if (action === 'toggle-maximize') {
      window.isMaximized() ? window.unmaximize() : window.maximize()
    } else if (action === 'close') {
      window.close()
    } else {
      log.error('Invalid action', action)
    }
  })

  IPC_EVENTS_MAIN.openSettings.on((event, tab) => {
    if (!validateIPCSender(event)) return

    createSettingsWindow(tab)
  })

  IPC_EVENTS_MAIN.screenshotPage.handle(async (event, rect) => {
    if (!validateIPCSender(event)) return null

    const window = getMainWindow()
    if (!window) return null

    const image = await window.webContents.capturePage(rect)
    return image.toDataURL()
  })

  IPC_EVENTS_MAIN.getUserConfig.handle(async (event) => {
    if (!validateIPCSender(event)) return null

    return getUserConfig()
  })

  IPC_EVENTS_MAIN.startDrag.on(async (event, { resourceId, filePath, fileType }) => {
    if (!validateIPCSender(event)) return

    log.debug('Start drag', resourceId, fileType)
    const sender = event.sender
    await handleDragStart(
      sender,
      resourceId,
      filePath,
      fileType,
      path.join(backendRootPath, 'resources')
    )
  })

  IPC_EVENTS_MAIN.zenModeExit.on((event) => {
    const win = getMainWindow()
    if (!win || win.isDestroyed() || event.sender !== win.webContents || !validateIPCSender(event))
      return
    setZenMode(win, false)
  })

  IPC_EVENTS_MAIN.zenModeToggle.on((event) => {
    const win = getMainWindow()
    if (!win || win.isDestroyed() || event.sender !== win.webContents || !validateIPCSender(event))
      return
    toggleZenMode(win)
  })

  IPC_EVENTS_MAIN.updateUserConfigSettings.on(async (event, settings) => {
    if (!validateIPCSender(event)) return

    if (settings.app_language !== undefined) {
      settings = {
        ...settings,
        app_language: normalizeAppLanguage(settings.app_language)
      }
    }
    if (
      settings.language_selected !== undefined &&
      typeof settings.language_selected !== 'boolean'
    ) {
      delete settings.language_selected
    }
    if (settings.shortcut_overrides !== undefined) {
      settings = {
        ...settings,
        shortcut_overrides: sanitizeShortcutOverrides(settings.shortcut_overrides)
      }
    }
    if (
      settings.force_dark_enabled !== undefined &&
      typeof settings.force_dark_enabled !== 'boolean'
    ) {
      delete settings.force_dark_enabled
    }
    if (settings.force_dark_sites !== undefined) {
      settings.force_dark_sites = sanitizeForcedDarkOverrides(settings.force_dark_sites)
    }
    if (settings.site_customizations !== undefined) {
      settings.site_customizations = sanitizeSiteCustomizations(settings.site_customizations)
    }
    if (
      settings.site_customizations_enabled !== undefined &&
      typeof settings.site_customizations_enabled !== 'boolean'
    ) {
      delete settings.site_customizations_enabled
    }
    if (settings.use_system_proxy !== undefined && typeof settings.use_system_proxy !== 'boolean') {
      delete settings.use_system_proxy
    }
    if (settings.desk_customization !== undefined) {
      settings = {
        ...settings,
        desk_customization: normalizeDeskCustomization(settings.desk_customization)
      }
    }
    const updatedSettings = updateUserConfigSettings(settings)
    if (settings.force_dark_enabled !== undefined || settings.force_dark_sites !== undefined) {
      for (const view of getWebContentsViews()) {
        void syncForcedDark(view.webContents, updatedSettings)
      }
    }
    if (
      settings.site_customizations !== undefined ||
      settings.site_customizations_enabled !== undefined
    ) {
      for (const view of getWebContentsViews()) {
        applySiteCustomization(view.webContents, updatedSettings)
      }
    }
    if (settings.shortcut_overrides !== undefined) refreshShortcutMenu()
    if (settings.app_language !== undefined) {
      setAppLanguage(updatedSettings.app_language)
      refreshShortcutMenu()
      refreshSettingsWindowTitle()
    }

    // Update menu items if tab orientation changed
    if (settings.tabs_orientation) {
      updateTabOrientationMenuItem()
    }

    if (typeof settings.spellcheck_enabled === 'boolean') {
      applySpellcheckToSession(
        session.fromPartition('persist:horizon'),
        settings.spellcheck_enabled
      )
      applySpellcheckToSession(
        session.fromPartition('persist:surf-app-session'),
        settings.spellcheck_enabled
      )
    }

    // notify other windows of the change
    ipcSenders.userConfigSettingsChange(updatedSettings)
  })

  IPC_EVENTS_MAIN.updateUserConfig.on(async (event, config) => {
    if (!validateIPCSender(event)) return

    updateUserConfig(config)
  })

  IPC_EVENTS_MAIN.updateInitializedTabs.on(async (event, value) => {
    if (!validateIPCSender(event)) return

    updateUserConfig({ initialized_tabs: value })
  })

  IPC_EVENTS_MAIN.getAppInfo.handle(async (event) => {
    if (!validateIPCSender(event)) return null

    const version = process.env.APP_VERSION ?? app.getVersion()
    const pkgrel = getPackageRelease()
    return {
      version: pkgrel ? `${version}-${pkgrel}` : version,
      platform: getPlatform()
    } as ElectronAppInfo
  })

  IPC_EVENTS_MAIN.interceptRequestHeaders.handle((event, { urls, partition }) => {
    if (!validateIPCSender(event)) return null
    if (
      !Array.isArray(urls) ||
      typeof partition !== 'string' ||
      !partition ||
      isDedicatedSessionPartition(partition)
    )
      return null

    const targetSession = session.fromPartition(partition)
    const allowedUrls = urls.filter((u): u is string => typeof u === 'string' && u.length > 0)
    if (allowedUrls.length === 0) return null

    const matchesFilter = (url: string) =>
      allowedUrls.some((pattern) => {
        if (pattern === '<all_urls>') return true
        const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')
        return new RegExp(`^${escaped}$`).test(url)
      })

    return new Promise((resolve, reject) => {
      let settled = false
      let timeout: ReturnType<typeof setTimeout> | null = null
      let removeListener: (() => void) | null = null

      const cleanup = () => {
        if (timeout) clearTimeout(timeout)
        timeout = null
        removeListener?.()
        removeListener = null
      }

      // Register through WebRequestManager so existing session security hooks are preserved.
      removeListener = getWebRequestManager().addBeforeSendHeaders(
        targetSession,
        (details, callback) => {
          callback({})
          if (settled || !matchesFilter(details.url)) return
          settled = true
          cleanup()
          resolve({ url: details.url, headers: details.requestHeaders })
        }
      )

      timeout = setTimeout(() => {
        if (settled) return
        settled = true
        cleanup()
        reject(new Error('Request interception timed out'))
      }, 20000)
    })
  })

  IPC_EVENTS_MAIN.nitorelAccountGet.handle(async (event) => {
    if (!validateIPCSender(event)) return { signedIn: false }
    return getAccount()
  })

  IPC_EVENTS_MAIN.nitorelSignIn.handle(async (event) => {
    if (!validateIPCSender(event)) return { error: 'invalid_sender' }
    try {
      stopSurfAuto()
      return await signIn(getMainWindow() ?? undefined)
    } catch (err) {
      log.warn('Nitorel sign-in failed', err)
      return { error: String((err as Error)?.message ?? err) }
    }
  })

  IPC_EVENTS_MAIN.nitorelSignOut.handle(async (event) => {
    if (!validateIPCSender(event)) return getAccount()
    stopSurfAuto()
    return signOut()
  })

  // Only the main window runs the notes sync; the request is limited to the vault's Surf folder.
  IPC_EVENTS_MAIN.nitorelSync.handle(async (event, req) => {
    const mainWindow = getMainWindow()
    if (
      !validateIPCSender(event) ||
      !mainWindow ||
      mainWindow.isDestroyed() ||
      event.sender.id !== mainWindow.webContents.id
    ) {
      return { status: 403, etag: null, body: '' }
    }
    try {
      return await syncRequest(req)
    } catch (err) {
      log.warn('Nitorel sync request failed', err)
      return { status: 0, etag: null, body: String((err as Error)?.message ?? err) }
    }
  })

  // Only the trusted main renderer may stage user-selected text in the fixed assistant sidebar.
  // The web guest cannot invoke this channel; this does not send data to the network.
  ipcMain.handle('surf-assistant:attach', async (event, raw: unknown) => {
    const invalid = {
      ok: false,
      message: pickLang('Bağlam eklenemedi.', 'Could not attach context.')
    }
    const mainWindow = getMainWindow()
    if (
      !validateIPCSender(event) ||
      !mainWindow ||
      mainWindow.isDestroyed() ||
      event.sender.id !== mainWindow.webContents.id
    )
      return invalid
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid
    const { targetId, sourceId, kind } = raw as {
      targetId?: unknown
      sourceId?: unknown
      kind?: unknown
    }
    if (
      typeof targetId !== 'string' ||
      targetId.length > 128 ||
      typeof sourceId !== 'string' ||
      sourceId.length > 128 ||
      (kind !== 'page' && kind !== 'selection')
    )
      return invalid
    const source = getSurfAssistantSourceContents(sourceId)
    const target = getSurfAssistantSidebarContents(targetId)
    if (!source || !target || source === target || source.isDestroyed()) return invalid
    const sourceUrl = source.getURL()
    if (!/^https?:\/\//i.test(sourceUrl) || sourceUrl === 'https://nitorel.surf/sor') return invalid
    try {
      let rawText: unknown
      if (kind === 'selection') {
        rawText = await source.executeJavaScriptInIsolatedWorld(1213, [
          { code: "window.getSelection()?.toString() || ''" }
        ])
      } else {
        // Prefer article extraction. Some app-like pages have no Defuddle article;
        // fall back to the visible main/article region, never form values or hidden DOM.
        try {
          const clip = await extractPage(source)
          if (clip.content.trim()) rawText = [clip.title, clip.content].filter(Boolean).join('\n\n')
        } catch {
          // A readable region may still be present.
        }
        if (
          !rawText &&
          getSurfAssistantSourceContents(sourceId) === source &&
          source.getURL() === sourceUrl
        ) {
          rawText = await source.executeJavaScriptInIsolatedWorld(1213, [
            {
              code: "(() => { const roots = [...document.querySelectorAll('article, main, [role=main]')]; const root = roots.find(el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' && el.innerText?.trim()); return root?.innerText?.trim() || ''; })()"
            }
          ])
        }
      }
      if (
        source.isDestroyed() ||
        source.getURL() !== sourceUrl ||
        getSurfAssistantSourceContents(sourceId) !== source ||
        getSurfAssistantSidebarContents(targetId) !== target
      )
        return invalid
      const fullText = typeof rawText === 'string' ? rawText.trim() : ''
      const text = fullText.slice(0, 12000).trim()
      // Tell the panel when the cap cut the page, so the missing tail is not silent.
      const truncated = fullText.length > 12000
      if (!text)
        return {
          ok: false,
          message:
            kind === 'selection'
              ? pickLang('Önce sayfada metin seç.', 'Select text on the page first.')
              : pickLang('Okunabilir sayfa metni bulunamadı.', 'No readable page text found.')
        }
      const payload = JSON.stringify(
        JSON.stringify(
          truncated ? { kind, text, truncated, sourceLength: fullText.length } : { kind, text }
        )
      )
      const staged = await target.executeJavaScriptInIsolatedWorld(1214, [
        {
          code: `(() => {
        if (location.href !== 'https://nitorel.surf/sor') return false
        if (!document.getElementById('attachment') || document.getElementById('consent-dialog')?.open || !document.getElementById('stop')?.hidden) return false
        document.dispatchEvent(new CustomEvent('surf-assistant-context', { detail: ${payload} }))
        return true
      })()`
        }
      ])
      return staged === true ? { ok: true, message: '' } : invalid
    } catch {
      return invalid
    }
  })

  // "Marks'a ekle" from the navigation bar: clips the active tab (see nitorelClipper.ts).
  IPC_EVENTS_MAIN.nitorelClip.handle(async (event) => {
    if (!validateIPCSender(event)) {
      return { ok: false, title: '', results: [] }
    }
    const contents = getActiveViewWebContents()
    if (!contents) {
      return {
        ok: false,
        title: '',
        results: [
          {
            target: 'marks' as const,
            ok: false,
            text: pickLang('Açık sekme yok', 'No open tab')
          }
        ]
      }
    }
    const outcome = await clipToMarks(contents)
    notifyClip(outcome)
    return outcome
  })

  ipcMain.handle('clipper:copy-markdown', async (event) => {
    if (!validateIPCSender(event)) return { ok: false, title: '' }
    const contents = getActiveViewWebContents()
    if (!contents) {
      return { ok: false, title: '', warning: pickLang('Açık sekme yok', 'No open tab') }
    }
    return clipPageToClipboard(contents)
  })

  ipcMain.handle('update:download-windows', async (event) => {
    if (!validateIPCSender(event)) {
      return { ok: false, error: pickLang('Yetkisiz istek', 'Unauthorized request') }
    }
    return downloadAndVerifyWindowsUpdate()
  })

  ipcMain.handle('reading-list:search', async (event, query: unknown) => {
    if (!validateIPCSender(event) || typeof query !== 'string') return []
    return searchReadingListFullText(query)
  })

  ipcMain.handle('privacy:clear-site-origin', async (event, origin: unknown) => {
    if (!validateIPCSender(event) || typeof origin !== 'string') return { ok: false, origin: '' }
    return clearSiteDataForOrigin(origin)
  })

  ipcMain.handle('window:open-normal', async (event, rawUrl: unknown) => {
    if (!validateIPCSender(event)) return false
    const safeUrl =
      typeof rawUrl === 'string' && /^https?:\/\//i.test(rawUrl.trim()) ? rawUrl.trim() : undefined
    createNormalBrowserWindow(safeUrl)
    return true
  })

  let latestMobileTabs: { id: string; url: string; title: string; sentAt: string }[] = []
  const dismissedMobileTabIds = new Set<string>()
  const captureMobileTabsFromState = (state: SurfWireState) => {
    const incoming = Array.isArray(state.mobileTabs) ? state.mobileTabs : []
    latestMobileTabs = incoming.filter((m) => !dismissedMobileTabIds.has(m.id))
  }

  ipcMain.handle('mobile-tabs:list', async (event) => {
    if (!validateIPCSender(event)) return []
    try {
      const account = await surfStateAccountIdentity()
      if (account) {
        const result = await surfE2ee.request(account.id, 'GET')
        if (result.status === 200 && result.body) {
          const parsed = normalizeSurfState(JSON.parse(result.body))
          captureMobileTabsFromState(parsed)
        }
      }
    } catch {
      // keep cached list on offline/locked error
    }
    return latestMobileTabs
  })

  ipcMain.handle('mobile-tabs:dismiss', async (event, id: unknown) => {
    if (!validateIPCSender(event) || typeof id !== 'string') return false
    dismissedMobileTabIds.add(id)
    latestMobileTabs = latestMobileTabs.filter((m) => m.id !== id)
    return true
  })

  // Renderers have no clipboard module: the preload script asks the main process.
  IPC_EVENTS_MAIN.clipboardWriteText.handle(async (event, text) => {
    if (!validateIPCSender(event)) throw new Error('invalid_sender')
    await writeClipboardText(String(text ?? ''))
  })

  // Only the address bar reads the clipboard, for its "Paste and go" item.
  IPC_EVENTS_MAIN.clipboardReadText.handle(async (event) => {
    if (!validateIPCSender(event) || !isCoreDocument(event.senderFrame?.url ?? '')) return ''
    return readClipboardLocationText()
  })

  IPC_EVENTS_MAIN.nitorelClipperSettingsGet.handle(async (event) => {
    if (!validateIPCSender(event)) throw new Error('invalid_sender')
    return getClipperSettings()
  })

  IPC_EVENTS_MAIN.nitorelClipperSettingsSet.handle(async (event, patch) => {
    if (!validateIPCSender(event)) throw new Error('invalid_sender')
    return updateClipperSettings(patch ?? {})
  })

  IPC_EVENTS_MAIN.nitorelClipPickFolder.handle(async (event) => {
    if (!validateIPCSender(event)) throw new Error('invalid_sender')
    const owner = BrowserWindow.fromWebContents(event.sender) ?? getMainWindow()
    const options: Electron.OpenDialogOptions = {
      title: pickLang('Kırpıntıların kaydedileceği klasör', 'Folder to save clippings'),
      defaultPath: getClipperSettings().localFolder,
      properties: ['openDirectory', 'createDirectory']
    }
    const result = owner
      ? await dialog.showOpenDialog(owner, options)
      : await dialog.showOpenDialog(options)
    if (result.canceled || !result.filePaths[0]) return getClipperSettings()
    return setClipperLocalFolder(result.filePaths[0])
  })

  IPC_EVENTS_MAIN.nitorelClipOpenFolder.handle(async (event) => {
    if (!validateIPCSender(event)) return
    await openClipFolder()
  })

  // New-tab capture box: send text to Dump / Marks / Day (the main process holds the session).
  IPC_EVENTS_MAIN.nitorelCapture.handle(async (event, { target, text, list }) => {
    if (!validateIPCSender(event)) return { ok: false, reason: 'failed', detail: 'invalid_sender' }
    if (typeof text !== 'string') return { ok: false, reason: 'failed', detail: 'empty' }
    if (target === 'dump') return sendToDump(text, typeof list === 'string' ? list : undefined)
    if (target === 'day') return sendToDay(text)
    if (target === 'marks') {
      const match = text.match(/https?:\/\/\S+/i)
      if (!match) return { ok: false, reason: 'failed', detail: 'no_link' }
      const note = text.replace(match[0], ' ').replace(/\s+/g, ' ').trim()
      return saveToMarks(match[0], note)
    }
    return { ok: false, reason: 'failed', detail: 'bad_target' }
  })

  IPC_EVENTS_MAIN.nitorelDumpOptions.handle(async (event) => {
    if (!validateIPCSender(event)) return { ok: false, reason: 'failed' }
    return getDumpCaptureOptions()
  })

  IPC_EVENTS_MAIN.nitorelDumpNotes.handle(async (event, input) => {
    if (!validateIPCSender(event)) return { ok: false, reason: 'failed' }
    const list = input?.list === '' ? '' : sanitizeDumpListName(input?.list)
    const shared = input?.shared
    const known = input?.known
    if (
      list === null ||
      (shared !== undefined && !isDumpSharedId(shared)) ||
      (known !== undefined && (typeof known !== 'string' || known.length > 64))
    ) {
      return { ok: false, reason: 'failed' }
    }
    return getDumpNotes({ list, shared, known })
  })

  IPC_EVENTS_MAIN.nitorelDumpSharedLists.handle(async (event) => {
    if (!validateIPCSender(event)) return { ok: false, reason: 'failed' }
    return getDumpSharedLists()
  })

  IPC_EVENTS_MAIN.nitorelDumpSharedAdd.handle(async (event, input) => {
    if (!validateIPCSender(event)) return 'failed'
    if (
      !isDumpSharedId(input?.shared) ||
      typeof input.id !== 'string' ||
      !/^[\w-]{16,64}$/.test(input.id) ||
      typeof input.text !== 'string'
    ) {
      return 'failed'
    }
    return addDumpSharedNote({ shared: input.shared, id: input.id, text: input.text })
  })

  IPC_EVENTS_MAIN.nitorelDumpNoteDone.handle(async (event, input) => {
    if (!validateIPCSender(event)) return 'failed'
    const list = input?.list === '' ? '' : sanitizeDumpListName(input?.list)
    if (
      list === null ||
      (input.shared !== undefined && !isDumpSharedId(input.shared)) ||
      typeof input.id !== 'string' ||
      !input.id ||
      input.id.length > 149 ||
      typeof input.done !== 'boolean' ||
      typeof input.revision !== 'string'
    ) {
      return 'failed'
    }
    return setDumpNoteDone({
      list,
      shared: input.shared,
      id: input.id,
      done: input.done,
      revision: input.revision
    })
  })

  IPC_EVENTS_MAIN.nitorelOpenApp.on((event, payload) => {
    if (!validateIPCSender(event)) return
    const app = typeof payload === 'string' ? payload : payload?.app
    const target = typeof payload === 'string' ? 'sidebar' : (payload?.target ?? 'sidebar')
    if (!isNitorelApp(app)) return
    const opener =
      target === 'tab'
        ? (url: string) => ipcSenders.openURL(url, true)
        : (url: string) => ipcSenders.openInSidebar(url)
    openNitorelApp(app, opener).catch((error) => {
      log.error(`failed to open Nitorel app ${app}`, error)
    })
  })

  IPC_EVENTS_MAIN.getSearchSuggestions.handle(async (event, query) => {
    if (!validateIPCSender(event) || typeof query !== 'string') return []
    return fetchSearchSuggestions(query)
  })

  IPC_EVENTS_MAIN.aiSummarizeKeyStatus.handle(async (event) => {
    if (!validateIPCSender(event)) return { configured: false, model: '' }
    return getGeminiKeyStatus()
  })

  IPC_EVENTS_MAIN.aiSummarizeKeySave.handle(async (event, apiKey) => {
    if (!validateIPCSender(event) || typeof apiKey !== 'string') {
      return { ok: false, error: pickLang('Geçersiz istek.', 'Invalid request.') }
    }
    return saveGeminiApiKey(apiKey)
  })

  IPC_EVENTS_MAIN.aiSummarizeKeyClear.handle(async (event) => {
    if (!validateIPCSender(event)) return { ok: false }
    return clearGeminiApiKey()
  })

  ipcMain.handle('surf-ai-custom:status', async (event) => {
    if (!validateIPCSender(event)) {
      return { provider: 'default', baseUrl: '', model: '', hasApiKey: false }
    }
    return getOpenAICompatibleStatus()
  })

  ipcMain.handle('surf-ai-custom:save', async (event, raw: unknown) => {
    if (!validateIPCSender(event) || !raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, error: pickLang('Geçersiz istek.', 'Invalid request.') }
    }
    const payload = raw as {
      provider?: 'default' | 'gemini' | 'openai-compatible'
      baseUrl?: string
      model?: string
      apiKey?: string
      clearApiKey?: boolean
    }
    const res = await saveOpenAICompatibleConfig(payload)
    if (res.ok) {
      ipcSenders.userConfigSettingsChange(getUserConfig().settings)
    }
    return res
  })

  ipcMain.handle('surf-ai-custom:models', async (event, raw: unknown) => {
    if (!validateIPCSender(event)) {
      return { ok: false, models: [], error: pickLang('Geçersiz istek.', 'Invalid request.') }
    }
    const override =
      raw && typeof raw === 'object' && !Array.isArray(raw)
        ? (raw as { baseUrl?: string; apiKey?: string })
        : undefined
    return fetchOpenAICompatibleModels(override)
  })

  ipcMain.handle('surf-ai-custom:test', async (event, raw: unknown) => {
    if (!validateIPCSender(event)) {
      return { ok: false, models: [], message: pickLang('Geçersiz istek.', 'Invalid request.') }
    }
    const override =
      raw && typeof raw === 'object' && !Array.isArray(raw)
        ? (raw as { baseUrl?: string; model?: string; apiKey?: string })
        : undefined
    return testOpenAICompatibleConnection(override)
  })

  ipcMain.handle('surf-ai-custom:chat', async (event, raw: unknown) => {
    const mainWindow = getMainWindow()
    if (
      !validateIPCSender(event) ||
      !mainWindow ||
      mainWindow.isDestroyed() ||
      event.sender.id !== mainWindow.webContents.id ||
      !raw ||
      typeof raw !== 'object' ||
      Array.isArray(raw)
    ) {
      return { ok: false, error: pickLang('Geçersiz istek.', 'Invalid request.') }
    }
    const payload = raw as {
      messages?: unknown
      context?: unknown
    }
    if (!Array.isArray(payload.messages) || payload.messages.length === 0) {
      return { ok: false, error: pickLang('Mesaj boş olamaz.', 'Message cannot be empty.') }
    }
    const cleanMessages: CustomChatMessage[] = payload.messages
      .filter(
        (m): m is CustomChatMessage =>
          Boolean(m) &&
          typeof m === 'object' &&
          ((m as CustomChatMessage).role === 'user' ||
            (m as CustomChatMessage).role === 'assistant') &&
          typeof (m as CustomChatMessage).content === 'string'
      )
      .slice(-12)

    let cleanContext: CustomChatContext | null = null
    if (payload.context && typeof payload.context === 'object' && !Array.isArray(payload.context)) {
      const ctx = payload.context as { kind?: unknown; text?: unknown; title?: unknown }
      if (
        (ctx.kind === 'page' || ctx.kind === 'selection') &&
        typeof ctx.text === 'string' &&
        ctx.text.trim()
      ) {
        cleanContext = {
          kind: ctx.kind,
          text: ctx.text.slice(0, 12000),
          title: typeof ctx.title === 'string' ? ctx.title.slice(0, 200) : undefined
        }
      }
    }

    return requestOpenAICompatibleChat({
      messages: cleanMessages,
      context: cleanContext
    })
  })

  ipcMain.handle('surf-ai-custom:extract-context', async (event, raw: unknown) => {
    const invalid = {
      ok: false,
      message: pickLang('Bağlam alınamadı.', 'Could not extract context.')
    }
    const mainWindow = getMainWindow()
    if (
      !validateIPCSender(event) ||
      !mainWindow ||
      mainWindow.isDestroyed() ||
      event.sender.id !== mainWindow.webContents.id ||
      !raw ||
      typeof raw !== 'object' ||
      Array.isArray(raw)
    ) {
      return invalid
    }
    const { sourceId, kind } = raw as { sourceId?: unknown; kind?: unknown }
    if (
      typeof sourceId !== 'string' ||
      sourceId.length > 128 ||
      (kind !== 'page' && kind !== 'selection')
    ) {
      return invalid
    }
    const source = getSurfAssistantSourceContents(sourceId)
    if (!source || source.isDestroyed()) return invalid
    const sourceUrl = source.getURL()
    if (!/^https?:\/\//i.test(sourceUrl) || sourceUrl === 'https://nitorel.surf/sor') {
      return invalid
    }
    try {
      let rawText: unknown
      let pageTitle = source.getTitle() || ''
      if (kind === 'selection') {
        rawText = await source.executeJavaScriptInIsolatedWorld(1213, [
          { code: "window.getSelection()?.toString() || ''" }
        ])
      } else {
        try {
          const clip = await extractPage(source)
          if (clip.title) pageTitle = clip.title
          if (clip.content.trim()) rawText = clip.content
        } catch {
          // fallback below
        }
        if (!rawText && !source.isDestroyed() && source.getURL() === sourceUrl) {
          rawText = await source.executeJavaScriptInIsolatedWorld(1213, [
            {
              code: "(() => { const roots = [...document.querySelectorAll('article, main, [role=main]')]; const root = roots.find(el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' && el.innerText?.trim()); return (root?.innerText || document.body?.innerText || '').trim(); })()"
            }
          ])
        }
      }
      const fullText = typeof rawText === 'string' ? rawText.trim() : ''
      const text = fullText.slice(0, 12000).trim()
      if (!text) {
        return {
          ok: false,
          message:
            kind === 'selection'
              ? pickLang('Önce sayfada metin seç.', 'Select text on the page first.')
              : pickLang('Okunabilir sayfa metni bulunamadı.', 'No readable page text found.')
        }
      }
      return {
        ok: true,
        kind,
        text,
        title: pageTitle,
        truncated: fullText.length > 12000,
        sourceLength: fullText.length
      }
    } catch {
      return invalid
    }
  })

  const activeCustomStreams = new Map<string, AbortController>()

  ipcMain.handle('surf-ai-custom:profile-upsert', async (event, raw: unknown) => {
    if (!validateIPCSender(event) || !raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, error: pickLang('Geçersiz istek.', 'Invalid request.') }
    }
    const payload = raw as {
      id?: string
      name: string
      baseUrl: string
      model: string
      apiKey?: string
      clearApiKey?: boolean
      activate?: boolean
    }
    const res = await upsertAiProfile(payload)
    if (res.ok) {
      ipcSenders.userConfigSettingsChange(getUserConfig().settings)
    }
    return res
  })

  ipcMain.handle('surf-ai-custom:profile-activate', async (event, raw: unknown) => {
    if (!validateIPCSender(event) || typeof raw !== 'string') {
      return { ok: false, error: pickLang('Geçersiz istek.', 'Invalid request.') }
    }
    const res = await activateAiProfile(raw)
    if (res.ok) {
      ipcSenders.userConfigSettingsChange(getUserConfig().settings)
    }
    return res
  })

  ipcMain.handle('surf-ai-custom:profile-delete', async (event, raw: unknown) => {
    if (!validateIPCSender(event) || typeof raw !== 'string') {
      return { ok: false }
    }
    const res = await deleteAiProfile(raw)
    ipcSenders.userConfigSettingsChange(getUserConfig().settings)
    return res
  })

  ipcMain.handle('surf-ai-custom:chat-stream', async (event, raw: unknown) => {
    const mainWindow = getMainWindow()
    if (
      !validateIPCSender(event) ||
      !mainWindow ||
      mainWindow.isDestroyed() ||
      event.sender.id !== mainWindow.webContents.id ||
      !raw ||
      typeof raw !== 'object' ||
      Array.isArray(raw)
    ) {
      return { ok: false, error: pickLang('Geçersiz istek.', 'Invalid request.') }
    }
    const payload = raw as {
      requestId?: unknown
      profileId?: unknown
      messages?: unknown
      context?: unknown
    }
    const requestId =
      typeof payload.requestId === 'string' && payload.requestId.trim()
        ? payload.requestId.trim().slice(0, 64)
        : `stream-${Date.now()}`
    if (!Array.isArray(payload.messages) || payload.messages.length === 0) {
      return { ok: false, error: pickLang('Mesaj boş olamaz.', 'Message cannot be empty.') }
    }
    const cleanMessages: CustomChatMessage[] = payload.messages
      .filter(
        (m): m is CustomChatMessage =>
          Boolean(m) &&
          typeof m === 'object' &&
          ((m as CustomChatMessage).role === 'user' ||
            (m as CustomChatMessage).role === 'assistant') &&
          typeof (m as CustomChatMessage).content === 'string'
      )
      .slice(-12)

    let cleanContext: CustomChatContext | null = null
    if (payload.context && typeof payload.context === 'object' && !Array.isArray(payload.context)) {
      const ctx = payload.context as { kind?: unknown; text?: unknown; title?: unknown }
      if (
        (ctx.kind === 'page' || ctx.kind === 'selection' || ctx.kind === 'multi-tab') &&
        typeof ctx.text === 'string' &&
        ctx.text.trim()
      ) {
        cleanContext = {
          kind: ctx.kind,
          text: ctx.text.slice(0, 12000),
          title: typeof ctx.title === 'string' ? ctx.title.slice(0, 200) : undefined
        }
      }
    }

    const prev = activeCustomStreams.get(requestId)
    if (prev) prev.abort()
    const controller = new AbortController()
    activeCustomStreams.set(requestId, controller)
    try {
      return await streamOpenAICompatibleChat(
        {
          messages: cleanMessages,
          context: cleanContext,
          profileId: typeof payload.profileId === 'string' ? payload.profileId : undefined
        },
        {
          signal: controller.signal,
          onChunk: (delta) => {
            if (!event.sender.isDestroyed()) {
              event.sender.send('surf-ai-custom:stream-chunk', { requestId, delta })
            }
          }
        }
      )
    } finally {
      if (activeCustomStreams.get(requestId) === controller) {
        activeCustomStreams.delete(requestId)
      }
    }
  })

  ipcMain.handle('surf-ai-custom:chat-stream-abort', async (event, raw: unknown) => {
    if (!validateIPCSender(event) || typeof raw !== 'string') return { ok: false }
    const ctrl = activeCustomStreams.get(raw)
    if (ctrl) {
      ctrl.abort()
      activeCustomStreams.delete(raw)
    }
    return { ok: true }
  })

  ipcMain.handle('surf-ai-custom:extract-multi-tab', async (event, raw: unknown) => {
    const invalid = {
      ok: false,
      message: pickLang(
        'Karşılaştırılacak en az 2 geçerli web sekmesi seç.',
        'Select at least 2 valid web tabs to synthesize.'
      )
    }
    const mainWindow = getMainWindow()
    if (
      !validateIPCSender(event) ||
      !mainWindow ||
      mainWindow.isDestroyed() ||
      event.sender.id !== mainWindow.webContents.id ||
      !raw ||
      typeof raw !== 'object' ||
      Array.isArray(raw)
    ) {
      return invalid
    }
    const { sourceIds } = raw as { sourceIds?: unknown }
    if (!Array.isArray(sourceIds) || sourceIds.length < 2) return invalid
    const ids = sourceIds
      .filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 128)
      .slice(0, 4)
    if (ids.length < 2) return invalid

    const extracted: Array<{ title: string; url: string; text: string }> = []
    for (const sid of ids) {
      const source = getSurfAssistantSourceContents(sid)
      if (!source || source.isDestroyed()) continue
      const sourceUrl = source.getURL()
      if (!/^https?:\/\//i.test(sourceUrl) || sourceUrl === 'https://nitorel.surf/sor') continue
      let text = ''
      let title = source.getTitle() || ''
      try {
        const clip = await extractPage(source)
        if (clip.title) title = clip.title
        if (clip.content.trim()) text = clip.content.trim()
      } catch {
        // fallback below
      }
      if (!text && !source.isDestroyed()) {
        try {
          const fallback = await source.executeJavaScriptInIsolatedWorld(1213, [
            {
              code: "(() => { const roots = [...document.querySelectorAll('article, main, [role=main]')]; const root = roots.find(el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' && el.innerText?.trim()); return (root?.innerText || document.body?.innerText || '').trim(); })()"
            }
          ])
          if (typeof fallback === 'string') text = fallback.trim()
        } catch {
          // ignore
        }
      }
      if (text) extracted.push({ title, url: sourceUrl, text })
    }

    const built = buildMultiTabContextText(extracted, 12000)
    if (built.includedCount < 1 || !built.text) {
      return {
        ok: false,
        message: pickLang(
          'Seçili sekmelerden okunabilir metin çıkarılamadı.',
          'Could not extract readable text from the selected tabs.'
        )
      }
    }

    return {
      ok: true,
      kind: 'multi-tab' as const,
      text: built.text,
      title: pickLang(
        `${built.includedCount} sekme karşılaştırması`,
        `Synthesis of ${built.includedCount} tabs`
      ),
      includedCount: built.includedCount,
      truncated: built.truncated,
      sourceLength: built.text.length
    }
  })

  ipcMain.handle('surf-assistant:attach-multi-tab', async (event, raw: unknown) => {
    const invalid = {
      ok: false,
      message: pickLang('Bağlam eklenemedi.', 'Could not attach context.')
    }
    const mainWindow = getMainWindow()
    if (
      !validateIPCSender(event) ||
      !mainWindow ||
      mainWindow.isDestroyed() ||
      event.sender.id !== mainWindow.webContents.id ||
      !raw ||
      typeof raw !== 'object' ||
      Array.isArray(raw)
    ) {
      return invalid
    }
    const { assistantViewId, text, title } = raw as {
      assistantViewId?: unknown
      text?: unknown
      title?: unknown
    }
    if (typeof assistantViewId !== 'string' || typeof text !== 'string' || !text.trim()) {
      return invalid
    }
    const assistant = getSurfAssistantSidebarContents(assistantViewId)
    if (!assistant || assistant.isDestroyed()) return invalid
    const cleanText = text.trim().slice(0, 12000)
    const payload = JSON.stringify({
      kind: 'page',
      text: cleanText,
      title: typeof title === 'string' ? title.slice(0, 160) : '',
      truncated: false,
      sourceLength: cleanText.length
    })
    try {
      await assistant.executeJavaScriptInIsolatedWorld(1214, [
        {
          code: `document.dispatchEvent(new CustomEvent('surf-assistant-context', { detail: ${payload} }))`
        }
      ])
      return { ok: true }
    } catch {
      return invalid
    }
  })

  ipcMain.handle('settings-bundle:export', async (event) => {
    if (!validateIPCSender(event)) return { ok: false }
    const win = BrowserWindow.fromWebContents(event.sender) ?? getMainWindow() ?? undefined
    const stamp = new Date().toISOString().slice(0, 10)
    const saveRes = await dialog.showSaveDialog(win as BrowserWindow, {
      title: pickLang(
        'Nitorel Surf Ayar Paketini Dışa Aktar',
        'Export Nitorel Surf Settings Bundle'
      ),
      defaultPath: path.join(app.getPath('documents'), `nitorel-surf-settings-${stamp}.json`),
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (saveRes.canceled || !saveRes.filePath) return { ok: false, canceled: true }
    try {
      const bundle = buildSettingsBundle(
        getUserConfig().settings as unknown as Record<string, unknown>
      )
      await fs.writeFile(saveRes.filePath, JSON.stringify(bundle, null, 2), 'utf8')
      return {
        ok: true,
        filePath: saveRes.filePath,
        count: Object.keys(bundle.settings).length
      }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle('settings-bundle:import', async (event) => {
    if (!validateIPCSender(event)) return { ok: false }
    const win = BrowserWindow.fromWebContents(event.sender) ?? getMainWindow() ?? undefined
    const openRes = await dialog.showOpenDialog(win as BrowserWindow, {
      title: pickLang(
        'Nitorel Surf Ayar Paketini İçe Aktar',
        'Import Nitorel Surf Settings Bundle'
      ),
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (openRes.canceled || !openRes.filePaths[0]) return { ok: false, canceled: true }
    try {
      const stat = await fs.stat(openRes.filePaths[0])
      if (stat.size > 1_048_576) {
        return {
          ok: false,
          error: pickLang('Dosya 1 MB sınırını aşıyor.', 'File exceeds the 1 MB limit.')
        }
      }
      const raw = await fs.readFile(openRes.filePaths[0], 'utf8')
      const parsed = parseSettingsBundle(raw)
      if (!parsed.ok) {
        return {
          ok: false,
          error: pickLang(
            'Geçerli bir Nitorel Surf ayar paketi değil.',
            'Not a valid Nitorel Surf settings bundle.'
          )
        }
      }
      updateUserConfigSettings(parsed.patch as Partial<UserSettings>)
      const updated = getUserConfig().settings
      if (updated.app_language) {
        setAppLanguage(normalizeAppLanguage(updated.app_language))
      }
      ipcSenders.userConfigSettingsChange(updated)
      return { ok: true, count: parsed.count, settings: updated }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle('theme-bundle:export', async (event) => {
    if (!validateIPCSender(event)) return { ok: false }
    const win = BrowserWindow.fromWebContents(event.sender) ?? getMainWindow() ?? undefined
    const s = getUserConfig().settings
    const themeSlug = s.app_theme || 'paper'
    const saveRes = await dialog.showSaveDialog(win as BrowserWindow, {
      title: pickLang('Temayı Dışa Aktar', 'Export Theme'),
      defaultPath: path.join(app.getPath('documents'), `nitorel-surf-theme-${themeSlug}.json`),
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (saveRes.canceled || !saveRes.filePath) return { ok: false, canceled: true }
    try {
      const bundle = buildThemeBundle(s)
      await fs.writeFile(saveRes.filePath, JSON.stringify(bundle, null, 2), 'utf8')
      return { ok: true, filePath: saveRes.filePath }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle('theme-bundle:import', async (event) => {
    if (!validateIPCSender(event)) return { ok: false }
    const win = BrowserWindow.fromWebContents(event.sender) ?? getMainWindow() ?? undefined
    const openRes = await dialog.showOpenDialog(win as BrowserWindow, {
      title: pickLang('Tema İçe Aktar', 'Import Theme'),
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (openRes.canceled || !openRes.filePaths[0]) return { ok: false, canceled: true }
    try {
      const stat = await fs.stat(openRes.filePaths[0])
      if (stat.size > 262_144) {
        return {
          ok: false,
          error: pickLang('Tema dosyası çok büyük.', 'Theme file is too large.')
        }
      }
      const raw = await fs.readFile(openRes.filePaths[0], 'utf8')
      const bundle = parseThemeBundle(raw)
      if (!bundle) {
        return {
          ok: false,
          error: pickLang('Geçerli bir tema JSON dosyası değil.', 'Not a valid theme JSON file.')
        }
      }
      updateUserConfigSettings({
        app_style: bundle.app_style,
        app_theme: bundle.app_theme,
        app_accent_color: bundle.app_accent_color,
        app_font_preset: bundle.app_font_preset,
        reader_font_scale: bundle.reader_font_scale
      })
      const updated = getUserConfig().settings
      ipcSenders.userConfigSettingsChange(updated)
      return { ok: true, bundle, settings: updated }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle('clipper:export-highlights-to-local', async (event, urlFilter?: unknown) => {
    if (!validateIPCSender(event)) return { ok: false, count: 0 }
    return exportHighlightsToLocalVault(typeof urlFilter === 'string' ? urlFilter : undefined)
  })

  // Sidebar agenda: the week's Marks tasks.
  IPC_EVENTS_MAIN.nitorelMarksAgenda.handle(async (event) => {
    if (!validateIPCSender(event)) return { ok: false, reason: 'failed' }
    return getMarksAgenda()
  })

  // Araştırma Masası & selection preview: authorized Marks collections & items.
  IPC_EVENTS_MAIN.nitorelMarksLibrary.handle(async (event, opts) => {
    if (!validateIPCSender(event)) return { ok: false, reason: 'failed', detail: 'invalid_sender' }
    return getMarksLibrary(opts ?? undefined)
  })

  IPC_EVENTS_MAIN.nitorelMarksCollectionCreate.handle(async (event, input) => {
    if (!validateIPCSender(event)) return { ok: false, reason: 'failed', detail: 'invalid_sender' }
    if (!input || !Number.isSafeInteger(input.revision) || typeof input.name !== 'string') {
      return { ok: false, reason: 'failed', detail: 'invalid_input' }
    }
    return createMarksCollection({
      revision: input.revision,
      name: input.name,
      parentId: typeof input.parentId === 'string' ? input.parentId : null,
      color: typeof input.color === 'string' ? input.color : undefined
    })
  })

  IPC_EVENTS_MAIN.nitorelMarksCollectionEdit.handle(async (event, input) => {
    if (!validateIPCSender(event)) return { ok: false, reason: 'failed', detail: 'invalid_sender' }
    if (
      !input ||
      !Number.isSafeInteger(input.revision) ||
      typeof input.id !== 'string' ||
      typeof input.name !== 'string'
    ) {
      return { ok: false, reason: 'failed', detail: 'invalid_input' }
    }
    return editMarksCollection({
      revision: input.revision,
      id: input.id,
      name: input.name,
      parentId: typeof input.parentId === 'string' ? input.parentId : null,
      color: typeof input.color === 'string' ? input.color : undefined
    })
  })

  IPC_EVENTS_MAIN.nitorelMarksSaveToCollection.handle(async (event, input) => {
    if (!validateIPCSender(event)) return { ok: false, reason: 'failed', detail: 'invalid_sender' }
    if (
      !input ||
      typeof input.url !== 'string' ||
      typeof input.collectionId !== 'string' ||
      !input.collectionId.trim()
    ) {
      return { ok: false, reason: 'failed', detail: 'invalid_input' }
    }
    return saveLinkToMarksCollection({
      url: input.url,
      title: typeof input.title === 'string' ? input.title : undefined,
      note: typeof input.note === 'string' ? input.note : undefined,
      collectionId: input.collectionId
    })
  })

  // Automatic upload never pulls, deletes, recreates or silently replaces a remote revision.
  // Explicit stop and account changes invalidate pending checks before any new write.
  const canSurfAuto = (event: Electron.IpcMainInvokeEvent) =>
    validateIPCSender(event) && isCoreDocument(event.senderFrame?.url ?? '')
  const getAutoBody = async (raw: unknown, accountId: string) => {
    const body = JSON.stringify(
      await canonicalSurfState(
        { ...(raw as Record<string, unknown>), collections: await getSurfCollections() },
        accountId
      )
    )
    if (Buffer.byteLength(body) > MAX_SURF_STATE_BYTES) {
      throw Error(pickLang('Yedek 2 MB sınırını aşıyor.', 'Backup exceeds the 2 MB limit.'))
    }
    return body
  }
  const encryptionNote = async (accountId: string) =>
    (await surfE2ee.status(accountId)) === 'on'
      ? pickLang('Bulut kopyası uçtan uca şifrelenir.', 'Cloud copy is end-to-end encrypted.')
      : pickLang(
          'Bulut dosyası uçtan uca şifreli değildir.',
          'Cloud file is not end-to-end encrypted.'
        )
  ipcMain.handle(
    'surf-state:e2ee',
    async (event, action: unknown, passphrase: unknown, raw: unknown) => {
      const fail = (error: string) => ({ ok: false as const, error })
      if (!canSurfAuto(event)) return fail(pickLang('Geçersiz istek.', 'Invalid request.'))
      if (surfAutoBusy || activeSurfLayoutLease()) {
        return fail(pickLang('Bir işlem sürüyor.', 'An operation is already in progress.'))
      }
      surfAutoBusy = true
      try {
        const account = await surfStateAccountIdentity()
        if (!account) {
          return fail(
            pickLang('Önce Nitorel hesabına giriş yapın.', 'Sign in to your Nitorel account first.')
          )
        }
        if (action !== 'status') {
          stopSurfAuto()
          if (action === 'forget') await surfE2ee.forget()
          else if (typeof passphrase !== 'string') {
            return fail(pickLang('Geçersiz istek.', 'Invalid request.'))
          } else if (action === 'unlock') await surfE2ee.unlock(account.id, passphrase)
          else if (action === 'reset')
            await surfE2ee.reset(
              account.id,
              passphrase,
              JSON.stringify(
                await canonicalSurfState(
                  { ...(raw as Record<string, unknown>), collections: await getSurfCollections() },
                  account.id
                )
              )
            )
          else return fail(pickLang('Geçersiz istek.', 'Invalid request.'))
        }
        return { ok: true as const, state: await surfE2ee.status(account.id) }
      } catch (err) {
        return fail(
          err instanceof Error ? err.message : pickLang('Bilinmeyen hata', 'Unknown error')
        )
      } finally {
        surfAutoBusy = false
      }
    }
  )
  ipcMain.handle('surf-state:auto-stop', (event) => {
    if (!canSurfAuto(event)) {
      return { enabled: false, message: pickLang('Geçersiz istek.', 'Invalid request.') }
    }
    stopSurfAuto()
    return surfAutoResult(
      surfAutoBusy
        ? pickLang(
            'Durduruldu; önceden başlatılan ağ isteği tamamlanabilir.',
            'Stopped; an already started network request may still complete.'
          )
        : pickLang('Otomatik bulut kaydı kapalı.', 'Automatic cloud backup is off.')
    )
  })
  ipcMain.handle('surf-state:auto-enable', async (event, raw: unknown) => {
    if (!canSurfAuto(event)) {
      return { enabled: false, message: pickLang('Geçersiz istek.', 'Invalid request.') }
    }
    if (surfAutoBusy || activeSurfLayoutLease()) {
      return surfAutoResult(pickLang('Bir işlem sürüyor.', 'An operation is already in progress.'))
    }
    if (surfAutoBaseline) {
      return surfAutoResult(pickLang('Otomatik bulut kaydı açık.', 'Automatic cloud backup is on.'))
    }
    const parent = BrowserWindow.fromWebContents(event.sender)
    if (!parent) return surfAutoResult(pickLang('Pencere bulunamadı.', 'Window not found.'))
    surfAutoBusy = true
    const generation = surfAutoGeneration
    try {
      const account = await surfStateAccountIdentity()
      if (!account) {
        return surfAutoResult(
          pickLang('Önce Nitorel hesabına giriş yapın.', 'Sign in to your Nitorel account first.')
        )
      }
      const body = await getAutoBody(raw, account.id)
      const remote = await surfE2ee.request(account.id, 'GET')
      if (remote.status !== 200 || !remote.etag)
        return surfAutoResult(
          pickLang(
            `Önce manuel bulut kaydını doğrulayın (${remote.status}).`,
            `Verify manual cloud backup first (${remote.status}).`
          )
        )
      if (JSON.stringify(normalizeSurfState(JSON.parse(remote.body))) !== body)
        return surfAutoResult(
          pickLang(
            'Yerel ve bulut düzeni farklı. Önce bulut kopyasını indirin ve farkı çözün; otomatik kayıt açılmadı.',
            'Local and cloud layouts differ. Download the cloud copy and resolve differences first; auto-save was not enabled.'
          )
        )
      const encNote = await encryptionNote(account.id)
      const consent = await dialog.showMessageBox(parent, {
        type: 'warning',
        buttons: [
          pickLang('Vazgeç', 'Cancel'),
          pickLang('Bu oturum için aç', 'Enable for this session')
        ],
        defaultId: 0,
        cancelId: 0,
        message: pickLang('Otomatik R2 kaydı açılsın mı?', 'Enable automatic R2 backup?'),
        detail: pickLang(
          `Hesap: ${account.email}\nHer 5 dakikada tarayıcı düzeni kontrol edilir. Başlıklar ve URL yolları özel bilgi içerebilir; çerezler ve parolalar gönderilmez. Bulut değişirse kayıt durur. Uygulama yeniden açıldığında varsayılan olarak kapalıdır. ${encNote}`,
          `Account: ${account.email}\nBrowser layout is checked every 5 minutes. Titles and URL paths may contain private info; cookies and passwords are never sent. Auto-save pauses if the cloud copy changes. It resets to off on app restart. ${encNote}`
        )
      })
      if (
        consent.response !== 1 ||
        generation !== surfAutoGeneration ||
        (await surfStateAccountIdentity())?.id !== account.id ||
        generation !== surfAutoGeneration
      )
        return surfAutoResult(
          pickLang('Otomatik kayıt açılmadı.', 'Automatic backup was not enabled.')
        )
      surfAutoBaseline = { accountId: account.id, etag: remote.etag, body }
      return surfAutoResult(
        pickLang('Otomatik bulut kaydı açık · 5 dk.', 'Automatic cloud backup on · 5 min.')
      )
    } catch {
      return surfAutoResult(
        pickLang(
          'Bağlantı veya veri doğrulama hatası; otomatik kayıt açılmadı.',
          'Connection or data validation error; automatic backup was not enabled.'
        )
      )
    } finally {
      surfAutoBusy = false
    }
  })
  ipcMain.handle('surf-state:auto-repo-pull-check', async (event, proposal: unknown) => {
    const pull = surfRepoPull
    surfRepoPull = null
    if (
      !canSurfAuto(event) ||
      !pull ||
      pull.senderId !== event.sender.id ||
      pull.generation !== surfAutoGeneration ||
      pull.expires < Date.now() ||
      JSON.stringify(proposal) !== JSON.stringify({ before: pull.before, after: pull.after })
    )
      return false
    return (
      (await surfStateAccountIdentity())?.id === pull.accountId &&
      pull.generation === surfAutoGeneration &&
      surfAutoBaseline?.accountId === pull.accountId &&
      !event.sender.isDestroyed()
    )
  })
  ipcMain.handle('surf-state:auto-tick', async (event, raw: unknown) => {
    if (!canSurfAuto(event)) {
      return { enabled: false, message: pickLang('Geçersiz istek.', 'Invalid request.') }
    }
    const base = surfAutoBaseline
    if (!base) {
      return surfAutoResult(
        pickLang('Otomatik bulut kaydı kapalı.', 'Automatic cloud backup is off.')
      )
    }
    if (surfAutoBusy) {
      return surfAutoResult(pickLang('Bir işlem sürüyor.', 'An operation is already in progress.'))
    }
    surfAutoBusy = true
    try {
      const account = await surfStateAccountIdentity()
      if (surfAutoBaseline !== base) {
        return surfAutoResult(pickLang('Otomatik kayıt durduruldu.', 'Automatic backup stopped.'))
      }
      if (account?.id !== base.accountId) {
        stopSurfAuto()
        return surfAutoResult(
          pickLang(
            'Hesap değişti; otomatik kayıt durdu.',
            'Account changed; automatic backup paused.'
          )
        )
      }
      const body = await getAutoBody(raw, base.accountId)
      if (surfAutoBaseline !== base) {
        return surfAutoResult(pickLang('Otomatik kayıt durduruldu.', 'Automatic backup stopped.'))
      }
      const remote = await surfE2ee.request(base.accountId, 'GET')
      if (surfAutoBaseline !== base) {
        return surfAutoResult(pickLang('Otomatik kayıt durduruldu.', 'Automatic backup stopped.'))
      }
      const decision = decideAutoSync(base, account.id, body, remote)
      if (decision === 'pause') {
        // Only a valid, authenticated remote snapshot can rebase the acknowledged revision.
        if (remote.status === 200 && remote.etag) {
          try {
            const plan = planSurfReconcile(
              normalizeSurfState(JSON.parse(base.body)),
              normalizeSurfState(JSON.parse(body)),
              normalizeSurfState(JSON.parse(remote.body))
            )
            if (
              (await surfStateAccountIdentity())?.id !== base.accountId ||
              surfAutoBaseline !== base
            ) {
              if (surfAutoBaseline === base) stopSurfAuto()
              return surfAutoResult(
                pickLang('Hesap veya kayıt durumu değişti.', 'Account or backup state changed.')
              )
            }
            const localState = normalizeSurfState(JSON.parse(body)),
              remoteState = normalizeSurfState(JSON.parse(remote.body))
            const repoMerge = planGitHubAppendMerge(
              normalizeSurfState(JSON.parse(base.body)),
              localState,
              remoteState
            )
            if (plan.kind === 'review' && repoMerge) {
              if (JSON.stringify(localState.githubRepos) !== JSON.stringify(repoMerge)) {
                surfRepoPull = {
                  generation: surfAutoGeneration,
                  senderId: event.sender.id,
                  accountId: base.accountId,
                  before: localState.githubRepos,
                  after: repoMerge,
                  expires: Date.now() + 30_000
                }
                return {
                  ...surfAutoResult(
                    pickLang('R2 GitHub listesi birleştiriliyor.', 'Merging R2 GitHub list.')
                  ),
                  repoPull: { before: localState.githubRepos, after: repoMerge }
                }
              }
              // Local list already contains both append-only edits; R2 CAS is safe.
              if (
                (await surfStateAccountIdentity())?.id !== base.accountId ||
                surfAutoBaseline !== base
              )
                return surfAutoResult(pickLang('Hesap değişti.', 'Account changed.'))
              const saved = await surfE2ee.request(base.accountId, 'PUT', body, remote.etag)
              if (surfAutoBaseline !== base) {
                return surfAutoResult(
                  pickLang('Otomatik kayıt durduruldu.', 'Automatic backup stopped.')
                )
              }
              if (saved.status !== 200 || !saved.etag) {
                stopSurfAuto()
                return surfAutoResult(
                  pickLang(
                    'R2 birleştirme yazması doğrulanamadı; veriler korunuyor.',
                    'Could not verify R2 merge write; data preserved.'
                  )
                )
              }
              surfAutoBaseline = { ...base, body, etag: saved.etag }
              return surfAutoResult(
                pickLang(
                  'GitHub depo listesi iki yönde eşitlendi.',
                  'GitHub repository list synced both ways.'
                )
              )
            }
            if (plan.kind === 'converged' || plan.kind === 'etag-only') {
              // Neither case writes to R2 or mutates the local browser. A later tick still uses CAS.
              surfAutoBaseline = {
                ...base,
                etag: remote.etag,
                body: plan.kind === 'converged' ? body : base.body
              }
              return surfAutoResult(plan.message)
            }
            stopSurfAuto()
            return surfAutoResult(plan.message)
          } catch {
            if (surfAutoBaseline === base) stopSurfAuto()
            return surfAutoResult(
              pickLang(
                'R2 sürümü doğrulanamadı; otomatik kayıt durdu.',
                'Could not verify R2 version; automatic backup paused.'
              )
            )
          }
        }
        stopSurfAuto()
        return surfAutoResult(
          pickLang(
            'Bulut sürümü veya erişim değişti. Otomatik kayıt durdu; veriler korunuyor.',
            'Cloud version or access changed. Automatic backup paused; data preserved.'
          )
        )
      }
      if (decision === 'retry')
        return surfAutoResult(
          pickLang(
            `R2 geçici hata (${remote.status}); sonraki kontrolde yeniden denenecek.`,
            `Temporary R2 error (${remote.status}); will retry on the next check.`
          )
        )
      if (decision === 'unchanged') {
        return surfAutoResult(pickLang('Bulut kaydı güncel.', 'Cloud backup is up to date.'))
      }
      // The actual write uses the last acknowledged ETag, never the latest observed unknown version.
      if ((await surfStateAccountIdentity())?.id !== base.accountId || surfAutoBaseline !== base) {
        return surfAutoResult(
          pickLang('Hesap veya kayıt durumu değişti.', 'Account or backup state changed.')
        )
      }
      const saved = await surfE2ee.request(base.accountId, 'PUT', body, base.etag)
      if (surfAutoBaseline !== base) {
        return surfAutoResult(pickLang('Otomatik kayıt durduruldu.', 'Automatic backup stopped.'))
      }
      if (saved.status === 412 || [401, 402, 403].includes(saved.status)) {
        stopSurfAuto()
        return surfAutoResult(
          pickLang(
            'Bulut çakışması veya erişim değişikliği; otomatik kayıt durdu.',
            'Cloud conflict or access change; automatic backup paused.'
          )
        )
      }
      if (saved.status !== 200 || !saved.etag)
        return surfAutoResult(
          pickLang(
            'Yazma doğrulanamadı; sonraki kontrol mevcut ETag ile yapılacak.',
            'Write could not be verified; next check will use the current ETag.'
          )
        )
      surfAutoBaseline = { ...base, body, etag: saved.etag }
      return surfAutoResult(pickLang('Bulut kaydı güncellendi.', 'Cloud backup updated.'))
    } catch {
      return surfAutoResult(
        pickLang(
          'Bağlantı veya veri hatası; yerel veri değişmedi.',
          'Connection or data error; local data unchanged.'
        )
      )
    } finally {
      surfAutoBusy = false
    }
  })
  ipcMain.handle('surf-state:cloud-save', async (event, raw: unknown) => {
    if (surfAutoBusy || activeSurfLayoutLease()) return false
    if (!validateIPCSender(event) || !isCoreDocument(event.senderFrame?.url ?? '')) return false
    const parent = BrowserWindow.fromWebContents(event.sender)
    if (!parent) return false
    stopSurfAuto()
    surfAutoBusy = true
    try {
      const account = await surfStateAccountIdentity()
      if (!account) {
        throw Error(pickLang('Nitorel hesabına giriş yapın.', 'Sign in to your Nitorel account.'))
      }
      const state = await canonicalSurfState(
        { ...(raw as Record<string, unknown>), collections: await getSurfCollections() },
        account.id
      )
      const text = JSON.stringify(state)
      if (Buffer.byteLength(text) > MAX_SURF_STATE_BYTES) {
        throw Error(pickLang('Yedek 2 MB sınırını aşıyor.', 'Backup exceeds the 2 MB limit.'))
      }
      const remote = await surfE2ee.request(account.id, 'GET')
      if (remote.status !== 200 && remote.status !== 404) {
        throw Error(
          pickLang(
            `R2 erişimi başarısız (${remote.status}). 402: Pro gerekli.`,
            `R2 access failed (${remote.status}). 402: Pro required.`
          )
        )
      }
      if (remote.status === 200 && !remote.etag) {
        throw Error(pickLang('Bulut sürümü doğrulanamadı.', 'Could not verify cloud version.'))
      }
      const existing = remote.status === 200 ? normalizeSurfState(JSON.parse(remote.body)) : null
      if (existing && JSON.stringify(existing) === text) {
        await dialog.showMessageBox(parent, {
          type: 'info',
          message: pickLang('Bulut kaydı zaten güncel.', 'Cloud backup is already up to date.')
        })
        return true
      }
      const encNote = await encryptionNote(account.id)
      const consent = await dialog.showMessageBox(parent, {
        type: 'warning',
        buttons: [pickLang('Vazgeç', 'Cancel'), pickLang('R2’ye kaydet', 'Save to R2')],
        defaultId: 0,
        cancelId: 0,
        message: existing
          ? pickLang(
              'Mevcut bulut anlık görüntüsü değiştirilsin mi?',
              'Overwrite existing cloud snapshot?'
            )
          : pickLang('Tarayıcı düzeni R2’ye kaydedilsin mi?', 'Save browser layout to R2?'),
        detail: pickLang(
          `Hesap: ${account.email}\nYerel: ${state.tabs.length} web sekmesi · ${state.collections.collections.length} koleksiyon · ${state.collections.items.length} bağlantı. ${existing ? `Bulut: ${existing.tabs.length} sekme · ${existing.collections.collections.length} koleksiyon. Mevcut bulut kopyasını önce indirin. ` : ''}Başlıklar ve URL yolları özel bilgi içerebilir. Sorgu ve fragment çıkarılır; çerezler ve parolalar gönderilmez. ${encNote}`,
          `Account: ${account.email}\nLocal: ${state.tabs.length} web tabs · ${state.collections.collections.length} collections · ${state.collections.items.length} links. ${existing ? `Cloud: ${existing.tabs.length} tabs · ${existing.collections.collections.length} collections. Download the existing cloud copy first. ` : ''}Titles and URL paths may contain private info. Query strings and fragments are stripped; cookies and passwords are never sent. ${encNote}`
        )
      })
      if (consent.response !== 1) return false
      const result = await surfE2ee.request(
        account.id,
        'PUT',
        text,
        remote.status === 200 ? remote.etag! : undefined
      )
      if (result.status === 412) {
        throw Error(
          pickLang(
            'Başka cihaz bulut kaydını değiştirdi. Veri üzerine yazılmadı.',
            'Another device updated the cloud backup. Data was not overwritten.'
          )
        )
      }
      if (result.status !== 200 || !result.etag) {
        throw Error(
          pickLang(
            `R2 kaydı doğrulanamadı (${result.status}).`,
            `Could not verify R2 backup (${result.status}).`
          )
        )
      }
      await dialog.showMessageBox(parent, {
        type: 'info',
        message: pickLang('R2 anlık görüntüsü kaydedildi', 'R2 snapshot saved'),
        detail: pickLang(
          `${state.tabs.length} web sekmesi · ${state.collections.collections.length} koleksiyon · ${state.groups.length} sekme klasörü`,
          `${state.tabs.length} web tabs · ${state.collections.collections.length} collections · ${state.groups.length} tab folders`
        )
      })
      return true
    } catch (err) {
      await dialog.showMessageBox(parent, {
        type: 'error',
        message: pickLang('Bulut kaydı başarısız', 'Cloud backup failed'),
        detail: err instanceof Error ? err.message : pickLang('Bilinmeyen hata', 'Unknown error')
      })
      return false
    } finally {
      surfAutoBusy = false
    }
  })
  // A short-lived lease is bound to the trusted core renderer and current OAuth account.
  ipcMain.handle('surf-state:layout-begin', async (event) => {
    if (!canSurfAuto(event) || surfAutoBusy || activeSurfLayoutLease()) return null
    const parent = BrowserWindow.fromWebContents(event.sender)
    if (!parent) return null
    stopSurfAuto()
    const generation = surfAutoGeneration
    surfAutoBusy = true
    try {
      const account = await surfStateAccountIdentity()
      if (!account) {
        throw Error(pickLang('Nitorel hesabına giriş yapın.', 'Sign in to your Nitorel account.'))
      }
      const result = await surfE2ee.request(account.id, 'GET')
      if (result.status !== 200 || !result.etag) {
        throw Error(
          pickLang(
            `R2 kaydı alınamadı (${result.status}).`,
            `Could not fetch R2 backup (${result.status}).`
          )
        )
      }
      const state = normalizeSurfState(JSON.parse(result.body))
      const consent = await dialog.showMessageBox(parent, {
        type: 'warning',
        buttons: [
          pickLang('Vazgeç', 'Cancel'),
          pickLang('Düzeni ve ayarları geri yükle', 'Restore layout and settings')
        ],
        defaultId: 0,
        cancelId: 0,
        message: pickLang('R2 çalışma düzenini geri yükle?', 'Restore R2 workspace layout?'),
        detail: pickLang(
          `Hesap: ${account.email}\n${state.workspaces.length} alan · ${state.tabs.length} web sekmesi · ${state.groups.length} grup. Eksik sekmeler ortak normal tarayıcı oturumunda oluşturulur; siteler ağ isteği yapabilir. Mevcut sekmeler kapanmaz. Koleksiyonlar ayrı geri yüklenir. Bulut genişliği, grid, bölüm görünümü, yönlendirme etkinliği ve otomatik arşiv süresi uygulanır; mevcut yönlendirme kuralları korunur, GitHub listeleri birleştirilir. Arşiv süresi mevcut sekmeleri de etkileyebilir. Otomatik bulut kaydı kapalı kalır.`,
          `Account: ${account.email}\n${state.workspaces.length} workspaces · ${state.tabs.length} web tabs · ${state.groups.length} groups. Missing tabs are created in the standard browser session; sites may make network requests. Existing tabs stay open. Collections are restored separately. Cloud width, grid, section layout, routing state, and auto-archive timeout are applied; existing routing rules are kept and GitHub lists are merged. Archive timeout may also affect existing tabs. Automatic cloud backup stays off.`
        )
      })
      if (
        consent.response !== 1 ||
        generation !== surfAutoGeneration ||
        (await surfStateAccountIdentity())?.id !== account.id ||
        generation !== surfAutoGeneration ||
        event.sender.isDestroyed()
      )
        return null
      const identities = await readSurfIdentities(account.id)
      if (
        generation !== surfAutoGeneration ||
        (await surfStateAccountIdentity())?.id !== account.id ||
        generation !== surfAutoGeneration
      )
        return null
      surfLayoutLease = {
        senderId: event.sender.id,
        accountId: account.id,
        generation,
        expires: Date.now() + 10 * 60_000,
        remote: state,
        identities
      }
      return { ...state, identities }
    } catch (err) {
      await dialog.showMessageBox(parent, {
        type: 'error',
        message: pickLang('R2 düzeni alınamadı', 'Could not load R2 layout'),
        detail: err instanceof Error ? err.message : pickLang('Bilinmeyen hata', 'Unknown error')
      })
      return null
    } finally {
      surfAutoBusy = false
    }
  })
  ipcMain.handle('surf-state:layout-check', async (event) => {
    const lease = activeSurfLayoutLease()
    if (!canSurfAuto(event) || !lease || lease.senderId !== event.sender.id) return false
    return (
      (await surfStateAccountIdentity())?.id === lease.accountId &&
      activeSurfLayoutLease() === lease &&
      !event.sender.isDestroyed()
    )
  })
  ipcMain.handle(
    'surf-state:layout-finish',
    async (event, summary: unknown, imported?: unknown) => {
      if (!canSurfAuto(event)) return false
      const lease = surfLayoutLease
      if (!lease || lease.senderId !== event.sender.id) return false
      let identityError = ''
      if (imported !== undefined) {
        let tmp: string | undefined
        try {
          if (
            activeSurfLayoutLease() !== lease ||
            (await surfStateAccountIdentity())?.id !== lease.accountId ||
            activeSurfLayoutLease() !== lease
          )
            throw Error(
              pickLang(
                'Hesap veya geri yükleme izni değişti.',
                'Account or restore permission changed.'
              )
            )
          const next = extendIdentityMap(lease.identities, imported, lease.remote)
          const file = surfIdentityFile(lease.accountId)
          tmp = file + '.' + surfIdentityUUID() + '.tmp'
          await fs.writeFile(tmp, JSON.stringify(next), {
            encoding: 'utf8',
            mode: 0o600,
            flag: 'wx'
          })
          if (
            activeSurfLayoutLease() !== lease ||
            (await surfStateAccountIdentity())?.id !== lease.accountId ||
            activeSurfLayoutLease() !== lease
          )
            throw Error(
              pickLang(
                'Hesap veya geri yükleme izni değişti.',
                'Account or restore permission changed.'
              )
            )
          await fs.rename(tmp, file)
          tmp = undefined
        } catch (err) {
          identityError =
            pickLang(
              ' Kimlik eşlemesi kaydedilemedi; otomatik kayıt açılmamalı. ',
              ' Could not save identity mapping; automatic backup should remain off. '
            ) + (err instanceof Error ? err.message : '')
        } finally {
          if (tmp) await fs.rm(tmp, { force: true }).catch(() => {})
        }
      }
      if (surfLayoutLease === lease) surfLayoutLease = null
      const parent = BrowserWindow.fromWebContents(event.sender)
      if (parent)
        await dialog.showMessageBox(parent, {
          type: identityError ? 'warning' : 'info',
          message: pickLang('R2 düzeni geri yükleme sonucu', 'R2 layout restore result'),
          detail:
            (typeof summary === 'string'
              ? summary.slice(0, 1000)
              : pickLang('İşlem sona erdi.', 'Operation finished.')) + identityError
        })
      return !identityError
    }
  )
  ipcMain.handle('surf-state:cloud-restore-collections', async (event) => {
    if (!validateIPCSender(event) || !isCoreDocument(event.senderFrame?.url ?? '')) return false
    const parent = BrowserWindow.fromWebContents(event.sender)
    if (!parent) return false
    if (surfAutoBusy || activeSurfLayoutLease()) {
      await dialog.showMessageBox(parent, {
        type: 'info',
        message: pickLang(
          'R2 işlemi sürüyor; tamamlandığında tekrar deneyin.',
          'An R2 operation is in progress; try again when it finishes.'
        )
      })
      return false
    }
    stopSurfAuto()
    const generation = surfAutoGeneration
    surfAutoBusy = true
    try {
      const account = await surfStateAccountIdentity()
      if (!account) {
        throw Error(pickLang('Nitorel hesabına giriş yapın.', 'Sign in to your Nitorel account.'))
      }
      const result = await surfE2ee.request(account.id, 'GET')
      if (result.status !== 200 || !result.etag) {
        throw Error(
          pickLang(
            `Bulut kaydı alınamadı (${result.status}).`,
            `Could not fetch cloud backup (${result.status}).`
          )
        )
      }
      const state = normalizeSurfState(JSON.parse(result.body))
      const consent = await dialog.showMessageBox(parent, {
        type: 'question',
        buttons: [
          pickLang('Vazgeç', 'Cancel'),
          pickLang('Koleksiyonları birleştir', 'Merge collections')
        ],
        defaultId: 0,
        cancelId: 0,
        message: pickLang('R2 koleksiyonları geri yüklensin mi?', 'Restore R2 collections?'),
        detail: pickLang(
          `Hesap: ${account.email}\n${state.collections.collections.length} koleksiyon · ${state.collections.items.length} bağlantı. Yerel koleksiyonlar silinmez. Çakışan kayıtların iki sürümü de korunur. Sekmeler açılmaz ve diğer sidebar ayarları değişmez. Otomatik bulut kaydı kapalı kalır.`,
          `Account: ${account.email}\n${state.collections.collections.length} collections · ${state.collections.items.length} links. Local collections are not deleted. Both versions of conflicting entries are preserved. No tabs are opened and other sidebar settings stay unchanged. Automatic cloud backup stays off.`
        )
      })
      if (consent.response !== 1) return false
      const authorized = async () =>
        generation === surfAutoGeneration &&
        (await surfStateAccountIdentity())?.id === account.id &&
        generation === surfAutoGeneration &&
        !event.sender.isDestroyed()
      const restored = await restoreCloudCollections(state, authorized, (snapshot) =>
        ipcSenders.surfCollectionsChanged(snapshot)
      )
      await dialog.showMessageBox(parent, {
        type: 'info',
        message: pickLang('Koleksiyonlar birleştirildi', 'Collections merged'),
        detail: pickLang(
          `${restored.folderCount} yeni klasör · ${restored.linkCount} yeni bağlantı · ${restored.conflicts} kimlik çakışması. Yerel kayıtlar korundu. Buluta yazılmadı.`,
          `${restored.folderCount} new folders · ${restored.linkCount} new links · ${restored.conflicts} ID conflicts. Local entries preserved. Nothing was written to the cloud.`
        )
      })
      return true
    } catch (err) {
      await dialog.showMessageBox(parent, {
        type: 'error',
        message: pickLang('R2 geri yükleme başarısız', 'R2 restore failed'),
        detail: err instanceof Error ? err.message : pickLang('Bilinmeyen hata', 'Unknown error')
      })
      return false
    } finally {
      surfAutoBusy = false
    }
  })
  ipcMain.handle('surf-state:cloud-download', async (event) => {
    if (!validateIPCSender(event) || !isCoreDocument(event.senderFrame?.url ?? '')) return false
    const parent = BrowserWindow.fromWebContents(event.sender)
    if (!parent) return false
    try {
      const account = await surfStateAccountIdentity()
      if (!account) {
        throw Error(pickLang('Nitorel hesabına giriş yapın.', 'Sign in to your Nitorel account.'))
      }
      const result = await surfE2ee.request(account.id, 'GET')
      if (result.status !== 200) {
        throw Error(
          pickLang(
            `Bulut kaydı alınamadı (${result.status}).`,
            `Could not fetch cloud backup (${result.status}).`
          )
        )
      }
      const state = normalizeSurfState(JSON.parse(result.body))
      const dest = await dialog.showSaveDialog(parent, {
        title: pickLang('R2 tarayıcı durumunu indir', 'Download R2 browser state'),
        defaultPath: 'nitorel-surf-sidebar-' + new Date().toISOString().slice(0, 10) + '.json',
        filters: [{ name: pickLang('Tarayıcı durumu', 'Browser state'), extensions: ['json'] }]
      })
      if (dest.canceled || !dest.filePath) return false
      if ((await surfStateAccountIdentity())?.id !== account.id) {
        throw Error(pickLang('Hesap değişti.', 'Account changed.'))
      }
      await fs.writeFile(dest.filePath, JSON.stringify(state, null, 2), {
        encoding: 'utf8',
        mode: 0o600,
        flag: 'wx'
      })
      await dialog.showMessageBox(parent, {
        type: 'info',
        message: pickLang('Bulut durumu indirildi', 'Cloud state downloaded'),
        detail: pickLang(
          'Mevcut yerel veriler değiştirilmedi. Bu dosya tam durum şemasını içerir; bağlantı yedeği geri yükleme komutuyla aynı format değildir.',
          'Existing local data was not modified. This file contains the full state schema; it is not the same format as the link backup restore command.'
        )
      })
      return true
    } catch (err) {
      await dialog.showMessageBox(parent, {
        type: 'error',
        message: pickLang('Bulut durumu indirilemedi', 'Could not download cloud state'),
        detail: err instanceof Error ? err.message : pickLang('Bilinmeyen hata', 'Unknown error')
      })
      return false
    }
  })

  ipcMain.handle('portable-backup:export', async (event, tabs: unknown) => {
    if (!validateIPCSender(event) || !isCoreDocument(event.senderFrame?.url ?? '')) return false
    const parent = BrowserWindow.fromWebContents(event.sender)
    if (!parent) return false
    try {
      const backup = makePortableBackup(await getSurfCollections(), tabs)
      const text = JSON.stringify(backup, null, 2)
      if (Buffer.byteLength(text) > MAX_BACKUP_BYTES) throw new Error('Too large')
      const consent = await dialog.showMessageBox(parent, {
        type: 'warning',
        buttons: [pickLang('Vazgeç', 'Cancel'), pickLang('Devam et', 'Continue')],
        defaultId: 0,
        cancelId: 0,
        message: pickLang('Taşınabilir bağlantı yedeği', 'Portable link backup'),
        detail: pickLang(
          'Yalnızca açık web sekmeleri ve koleksiyonlar. URL sorgu ve fragment bilgileri çıkarılır; başlıklar ve yollar yine özel bilgi içerebilir. Dosya şifreli değildir. Çerezler, oturum verileri, parolalar ve Nitorel Marks dahil değildir.',
          'Only open web tabs and collections. URL query strings and fragments are stripped; titles and paths may still contain private info. The file is unencrypted. Cookies, session data, passwords, and Nitorel Marks are not included.'
        )
      })
      if (consent.response !== 1) return false
      const dest = await dialog.showSaveDialog(parent, {
        title: pickLang('Bağlantı yedeğini kaydet', 'Save link backup'),
        defaultPath: 'nitorel-surf-' + new Date().toISOString().slice(0, 10) + '.json',
        filters: [{ name: pickLang('Nitorel yedeği', 'Nitorel backup'), extensions: ['json'] }]
      })
      if (dest.canceled || !dest.filePath) return false
      // No existing backup is overwritten, even if the save picker allows it.
      await fs.writeFile(dest.filePath, text, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
      await dialog.showMessageBox(parent, {
        type: 'info',
        message: pickLang('Yedek kaydedildi', 'Backup saved'),
        detail: pickLang(
          `${backup.tabs.length} sekme · ${backup.folders.length} koleksiyon · ${backup.links.length} bağlantı`,
          `${backup.tabs.length} tabs · ${backup.folders.length} collections · ${backup.links.length} links`
        )
      })
      return true
    } catch {
      await dialog.showMessageBox(parent, {
        type: 'error',
        message: pickLang('Yedek kaydedilemedi', 'Could not save backup'),
        detail: pickLang(
          'Yeni bir dosya adı seçin. Mevcut dosya üzerine yazılmaz; boş veya aşırı büyük yedekler desteklenmez.',
          'Choose a new file name. Existing files are never overwritten; empty or oversized backups are not supported.'
        )
      })
      return false
    }
  })
  ipcMain.handle('portable-backup:restore', async (event) => {
    if (!validateIPCSender(event) || !isCoreDocument(event.senderFrame?.url ?? '')) return false
    const parent = BrowserWindow.fromWebContents(event.sender)
    if (!parent) return false
    try {
      const src = await dialog.showOpenDialog(parent, {
        title: pickLang('Bağlantı yedeği seç', 'Select link backup'),
        properties: ['openFile'],
        filters: [{ name: pickLang('Nitorel yedeği', 'Nitorel backup'), extensions: ['json'] }]
      })
      if (src.canceled || !src.filePaths[0]) return false
      const handle = await fs.open(src.filePaths[0], 'r')
      let text: string
      try {
        const stat = await handle.stat()
        if (!stat.isFile() || stat.size > MAX_BACKUP_BYTES) throw new Error('Invalid file')
        const buffer = Buffer.alloc(MAX_BACKUP_BYTES + 1)
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
        if (bytesRead > MAX_BACKUP_BYTES) throw new Error('Too large')
        text = buffer.subarray(0, bytesRead).toString('utf8')
      } finally {
        await handle.close()
      }
      const backup = parsePortableBackup(JSON.parse(text))
      const consent = await dialog.showMessageBox(parent, {
        type: 'question',
        buttons: [pickLang('Vazgeç', 'Cancel'), pickLang('Geri yükle', 'Restore')],
        defaultId: 0,
        cancelId: 0,
        message: pickLang(
          'Yeni kurtarma koleksiyonu oluşturulsun mu?',
          'Create a new recovery collection?'
        ),
        detail: pickLang(
          `${backup.tabs.length} sekme · ${backup.folders.length} koleksiyon · ${backup.links.length} bağlantı. Mevcut veriler korunur; hiçbir web sayfası otomatik açılmaz.`,
          `${backup.tabs.length} tabs · ${backup.folders.length} collections · ${backup.links.length} links. Existing data is preserved; no web pages will open automatically.`
        )
      })
      if (consent.response !== 1) return false
      const result = await restorePortableBackup(backup, (snapshot) =>
        ipcSenders.surfCollectionsChanged(snapshot)
      )
      await dialog.showMessageBox(parent, {
        type: 'info',
        message: pickLang('Yedek geri yüklendi', 'Backup restored'),
        detail: pickLang(
          `Koleksiyonlar altında Geri yüklenen yedek: ${result.folders} klasör · ${result.links} bağlantı.`,
          `Under Collections as Restored backup: ${result.folders} folders · ${result.links} links.`
        )
      })
      return true
    } catch {
      await dialog.showMessageBox(parent, {
        type: 'error',
        message: pickLang('Yedek geri yüklenemedi', 'Could not restore backup'),
        detail: pickLang(
          'Dosya biçimini, boyutunu ve içeriğini kontrol edin.',
          'Check the file format, size, and contents.'
        )
      })
      return false
    }
  })

  IPC_EVENTS_MAIN.surfCollectionsGet.handle(async (event) => {
    if (!validateIPCSender(event)) {
      return { version: 1 as const, collections: [], items: [], selectedCollectionId: null }
    }
    return getSurfCollections()
  })

  IPC_EVENTS_MAIN.surfCollectionsMutate.handle(async (event, input) => {
    if (!validateIPCSender(event)) {
      return { ok: false, error: 'invalid_sender' }
    }
    if (!input || typeof input !== 'object' || typeof input.type !== 'string') {
      return { ok: false, error: 'invalid_input' }
    }
    return mutateSurfCollections(input, (snapshot) => {
      ipcSenders.surfCollectionsChanged(snapshot)
    })
  })

  IPC_EVENTS_MAIN.nitorelSelectionSaveDump.handle(async (event, input) => {
    if (!validateIPCSender(event)) return { ok: false, reason: 'failed', detail: 'invalid_sender' }
    if (
      !input ||
      typeof input.quote !== 'string' ||
      typeof input.url !== 'string' ||
      typeof input.operationId !== 'string'
    ) {
      return { ok: false, reason: 'failed', detail: 'invalid_input' }
    }
    return sendSelectionToDump({
      quote: input.quote,
      title: typeof input.title === 'string' ? input.title : '',
      url: input.url,
      operationId: input.operationId
    })
  })

  IPC_EVENTS_MAIN.nitorelSelectionSaveMarks.handle(async (event, input) => {
    if (!validateIPCSender(event)) return { ok: false, reason: 'failed', detail: 'invalid_sender' }
    if (
      !input ||
      typeof input.quote !== 'string' ||
      typeof input.url !== 'string' ||
      typeof input.operationId !== 'string'
    ) {
      return { ok: false, reason: 'failed', detail: 'invalid_input' }
    }
    return saveSelectionToMarks({
      quote: input.quote,
      title: typeof input.title === 'string' ? input.title : '',
      url: input.url,
      comment: typeof input.comment === 'string' ? input.comment : '',
      collectionId:
        typeof input.collectionId === 'string' || input.collectionId === null
          ? input.collectionId
          : null,
      location: input.location ?? null,
      operationId: input.operationId
    })
  })

  // Relay overlay state from Core -> managed overlay views, and actions from overlay -> Core.
  IPC_EVENTS_MAIN.selectionOverlayUpdate.on((event, payload) => {
    if (!validateIPCSender(event)) return
    for (const view of getWebContentsViews()) {
      if (view.webContents.isDestroyed()) continue
      const viewUrl = view.webContents.getURL()
      if (isOverlayDocument(viewUrl) && viewUrl.includes('overlayId=selection-capture')) {
        IPC_EVENTS_MAIN.selectionOverlayUpdate.sendToWebContents(view.webContents, payload)
      }
    }
  })

  IPC_EVENTS_MAIN.selectionOverlayCopy.handle(async (event, input) => {
    if (!validateIPCSender(event) || typeof input?.viewId !== 'string') return false
    const view = getViewManager()?.views.get(input.viewId)
    if (!view || view.isOverlay || view.wcv.webContents.isDestroyed()) return false
    // The page keeps its selection while the toolbar has focus, so this copies formatting too.
    view.wcv.webContents.copy()
    return true
  })

  IPC_EVENTS_MAIN.pageMenuAction.on((event, payload) => {
    if (!validateIPCSender(event) || !payload || typeof payload !== 'object') return
    handlePageMenuAction(event.sender.id, payload)
  })

  IPC_EVENTS_MAIN.selectionOverlayAction.on((event, payload) => {
    if (!validateIPCSender(event)) return
    const mainWindow = getMainWindow()
    if (!mainWindow || mainWindow.isDestroyed()) return
    IPC_EVENTS_MAIN.selectionOverlayAction.sendToWebContents(mainWindow.webContents, payload)
  })

  IPC_EVENTS_MAIN.nitorelMarksTaskDone.handle(async (event, input) => {
    if (!validateIPCSender(event)) return 'failed'
    if (
      !input ||
      !Number.isSafeInteger(input.version) ||
      typeof input.project_id !== 'string' ||
      typeof input.id !== 'string' ||
      typeof input.done !== 'boolean'
    )
      return 'failed'
    return setMarksTaskDone(input)
  })

  IPC_EVENTS_MAIN.nitorelMarksProjectCreate.handle(async (event, input) => {
    if (!validateIPCSender(event)) return 'failed'
    const title = typeof input?.title === 'string' ? input.title.trim() : ''
    if (
      !input ||
      !Number.isSafeInteger(input.version) ||
      !title ||
      title.length > MARKS_TASK_TITLE_MAX ||
      !(
        input.due_date === null ||
        (typeof input.due_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.due_date))
      )
    )
      return 'failed'
    return createMarksProject({ version: input.version, title, due_date: input.due_date })
  })

  IPC_EVENTS_MAIN.nitorelMarksTaskCreate.handle(async (event, input) => {
    if (!validateIPCSender(event)) return 'failed'
    const title = typeof input?.title === 'string' ? input.title.trim() : ''
    if (
      !input ||
      !Number.isSafeInteger(input.version) ||
      typeof input.project_id !== 'string' ||
      !input.project_id ||
      !title ||
      title.length > MARKS_TASK_TITLE_MAX ||
      !(
        input.due_date === null ||
        (typeof input.due_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.due_date))
      )
    )
      return 'failed'
    return createMarksTask({ ...input, title })
  })

  IPC_EVENTS_MAIN.isDefaultBrowser.handle((event) => {
    if (!validateIPCSender(event)) return null

    return isDefaultBrowser()
  })

  IPC_EVENTS_MAIN.setPrompts.on((event, prompts) => {
    if (!validateIPCSender(event)) return

    const window = getSettingsWindow()
    if (!window) {
      log.error('Settings window not found')
      return
    }

    IPC_EVENTS_MAIN.setPrompts.sendToWebContents(window.webContents, prompts)
  })

  IPC_EVENTS_MAIN.requestPrompts.on((event) => {
    if (!validateIPCSender(event)) return

    ipcSenders.getPrompts()
  })

  IPC_EVENTS_MAIN.resetPrompt.on((event, id) => {
    if (!validateIPCSender(event)) return

    ipcSenders.resetPrompt(id)
  })

  IPC_EVENTS_MAIN.openURL.on((event, { url, active, scopeId }) => {
    if (!validateIPCSender(event)) return
    ipcSenders.openURL(url, active, scopeId)
  })

  IPC_EVENTS_MAIN.openInvitePage.on((event) => {
    if (!validateIPCSender(event)) return
    ipcSenders.openInvitePage()
  })

  IPC_EVENTS_MAIN.updatePrompt.on((event, { id, content }) => {
    if (!validateIPCSender(event)) return

    ipcSenders.updatePrompt(id, content)
  })

  IPC_EVENTS_MAIN.openResourceLocally.on((event, resourceId: string) => {
    if (!validateIPCSender(event) || !isSafeResourceId(resourceId)) return

    try {
      const basePath = path.join(backendRootPath, 'resources')
      openResourceAsFile(resourceId, basePath)
    } catch (error) {
      log.error('Error opening resource file:', error)
    }
  })

  IPC_EVENTS_MAIN.exportResource.on((event, resourceId: string) => {
    if (!validateIPCSender(event) || !isSafeResourceId(resourceId)) return

    try {
      const basePath = path.join(backendRootPath, 'resources')
      exportResource(resourceId, basePath)
    } catch (error) {
      log.error('Error opening resource file:', error)
    }
  })

  IPC_EVENTS_MAIN.resetBackgroundImage.on((event) => {
    if (!validateIPCSender(event)) return

    ipcSenders.resetBackgroundImage()
  })

  IPC_EVENTS_MAIN.updateSpacesList.on((event, data) => {
    if (!validateIPCSender(event)) return

    updateCachedSpaces(data)
  })

  IPC_EVENTS_MAIN.updateViewBounds.on((event, { viewId, bounds }) => {
    if (!validateIPCSender(event)) return

    ipcSenders.updateViewBounds(viewId, bounds)
  })

  IPC_EVENTS_MAIN.focusMainRenderer.on((event) => {
    if (!validateIPCSender(event)) return
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return []
    }
    window.webContents.focus()
    return true
  })

  IPC_EVENTS_MAIN.privacyClearBrowsingData.handle(async (event, options) => {
    if (!validateIPCSender(event)) return { cleared: [] }
    return clearBrowsingData(options ?? {})
  })

  IPC_EVENTS_MAIN.privacyListPermissions.handle(async (event) => {
    if (!validateIPCSender(event)) return []
    return listStoredPermissions()
  })

  IPC_EVENTS_MAIN.privacyRevokePermission.handle(async (event, payload) => {
    if (!validateIPCSender(event)) return []
    if (!payload?.sessionId || !payload?.origin || !payload?.permission) {
      return listStoredPermissions()
    }
    return revokeStoredPermission(payload.sessionId, payload.origin, payload.permission)
  })

  IPC_EVENTS_MAIN.privacyClearAllPermissions.handle(async (event) => {
    if (!validateIPCSender(event)) return []
    return clearAllStoredPermissions()
  })

  IPC_EVENTS_MAIN.adblockSiteSetExempt.handle(async (event, payload) => {
    if (!validateIPCSender(event)) {
      return { allowlist: [], host: null, exempt: false }
    }
    return setAdblockSiteExempt(payload?.host ?? '', Boolean(payload?.exempt))
  })

  IPC_EVENTS_MAIN.downloadsList.handle(async (event) => {
    if (!validateIPCSender(event)) return []
    return listTrackedDownloads()
  })

  IPC_EVENTS_MAIN.downloadCancel.handle(async (event, id) => {
    if (!validateIPCSender(event) || typeof id !== 'string') return false
    return cancelTrackedDownload(id)
  })

  IPC_EVENTS_MAIN.downloadPause.handle(async (event, id) => {
    if (!validateIPCSender(event) || typeof id !== 'string') return false
    return pauseTrackedDownload(id)
  })

  IPC_EVENTS_MAIN.downloadResume.handle(async (event, id) => {
    if (!validateIPCSender(event) || typeof id !== 'string') return false
    return resumeTrackedDownload(id)
  })

  IPC_EVENTS_MAIN.downloadRetry.handle(async (event, id) => {
    if (!validateIPCSender(event) || typeof id !== 'string') return false
    return retryTrackedDownload(id)
  })

  ipcMain.on('download:start-drag', (event, id: unknown) => {
    if (!validateIPCSender(event) || typeof id !== 'string') return
    startTrackedDownloadDrag(event.sender, id)
  })

  IPC_EVENTS_MAIN.downloadShowInFolder.handle(async (event, id) => {
    if (!validateIPCSender(event) || typeof id !== 'string') return false
    return showTrackedDownloadInFolder(id)
  })

  IPC_EVENTS_MAIN.downloadOpenFile.handle(async (event, id) => {
    if (!validateIPCSender(event) || typeof id !== 'string') return false
    return openTrackedDownload(id)
  })

  IPC_EVENTS_MAIN.downloadsClearFinished.handle(async (event) => {
    if (!validateIPCSender(event)) return []
    return clearFinishedDownloads()
  })

  IPC_EVENTS_MAIN.toggleReaderModeActive.handle(async (event) => {
    if (!validateIPCSender(event)) return { ok: false, reason: 'unsupported' }
    const active = getActiveViewWebContents()
    if (!active) return { ok: false, reason: 'unsupported' }
    return toggleReaderModeOnWebContents(active)
  })

  // Raw dedicated IPC avoids routing a password through generic logged event payloads.
  ipcMain.handle('workspace-lock:status', (event, input: unknown) => {
    if (!validateIPCSender(event) || !isCoreDocument(event.senderFrame?.url ?? '')) return 'error'
    const ws = parseWorkspaceSession(input)
    return ws ? workspaceLockStatus(ws.id) : 'error'
  })

  // Password vault, contact profile, and migration IPC: strictly Core or Settings windows only.
  registerPasswordAndMigrationIpc(
    (event) => {
      if (!validateIPCSender(event)) return false
      const mainWindow = getMainWindow()
      const settingsWindow = getSettingsWindow()
      return Boolean(
        (mainWindow &&
          !mainWindow.isDestroyed() &&
          event.sender.id === mainWindow.webContents.id) ||
          (settingsWindow &&
            !settingsWindow.isDestroyed() &&
            event.sender.id === settingsWindow.webContents.id)
      )
    },
    (snapshot) => ipcSenders.surfCollectionsChanged(snapshot)
  )
  ipcMain.handle('workspace-lock:action', async (event, input: unknown) => {
    if (!validateIPCSender(event) || !isCoreDocument(event.senderFrame?.url ?? '')) return false
    const ws = parseWorkspaceSession(input)
    if (!ws || !input || typeof input !== 'object') return false
    const { action, password, newPassword, url } = input as Record<string, unknown>
    if (!['open', 'reset', 'set', 'remove'].includes(String(action))) return false
    if (url !== undefined && !isWorkspaceWebUrl(url)) return false
    if (isWorkspaceSessionResetting(ws.id)) return false
    return withWorkspaceLock(
      ws.id,
      async () => {
        const status = workspaceLockStatus(ws.id)
        if (status === 'error' || !(await authenticateWorkspace(ws.id, password))) return false
        if (action === 'open') {
          createIncognitoWindow(url as string | undefined, ws, true)
          return true
        }
        if (action === 'reset') return resetWorkspaceSession(ws, true)
        // Never change the password while an authenticated browsing window is open.
        if (hasWorkspaceWindow(ws.id)) return false
        if (action === 'set' && validWorkspacePassword(newPassword)) {
          await setWorkspaceLock(ws.id, newPassword)
          return true
        }
        if (action === 'remove' && status === 'locked') {
          removeWorkspaceLock(ws.id)
          return true
        }
        return false
      },
      false
    )
  })

  IPC_EVENTS_MAIN.openWorkspaceSession.handle(async (event, input) => {
    if (!validateIPCSender(event) || !isCoreDocument(event.senderFrame?.url ?? '')) return false
    const workspace = parseWorkspaceSession(input)
    if (
      !workspace ||
      isWorkspaceSessionResetting(workspace.id) ||
      workspaceLockBlocks(workspace.id)
    )
      return false
    if (input.url !== undefined && !isWorkspaceWebUrl(input.url)) return false
    try {
      createIncognitoWindow(input.url, workspace)
      return true
    } catch {
      return false
    }
  })

  IPC_EVENTS_MAIN.resetWorkspaceSession.handle(async (event, input) => {
    if (!validateIPCSender(event) || !isCoreDocument(event.senderFrame?.url ?? '')) return false
    const workspace = parseWorkspaceSession(input)
    if (!workspace) return false
    return resetWorkspaceSession(workspace)
  })

  ipcMain.handle('workspace-extensions:list', async (event, input: unknown) => {
    if (!validateIPCSender(event) || !isCoreDocument(event.senderFrame?.url ?? '')) return []
    const workspace = parseWorkspaceSession(input)
    if (
      !workspace ||
      isWorkspaceSessionResetting(workspace.id) ||
      workspaceLockBlocks(workspace.id)
    )
      return []
    return hydrateWorkspaceExtensions(workspace.id)
  })

  ipcMain.handle('workspace-extensions:install', async (event, input: unknown) => {
    if (!validateIPCSender(event) || !isCoreDocument(event.senderFrame?.url ?? '')) {
      return {
        ok: false,
        error: pickLang('Yetkisiz istek.', 'Unauthorized request.'),
        extensions: []
      }
    }
    const workspace = parseWorkspaceSession(input)
    const parent = BrowserWindow.fromWebContents(event.sender) ?? getMainWindow()
    if (
      !workspace ||
      !parent ||
      parent.isDestroyed() ||
      isWorkspaceSessionResetting(workspace.id) ||
      workspaceLockBlocks(workspace.id)
    ) {
      return {
        ok: false,
        error: pickLang('Çalışma alanı kullanılamıyor.', 'Workspace is unavailable.'),
        extensions: []
      }
    }
    return installWorkspaceExtension(parent, workspace)
  })

  ipcMain.handle(
    'workspace-extensions:remove',
    async (event, input: { workspace?: unknown; extensionId?: unknown }) => {
      if (!validateIPCSender(event) || !isCoreDocument(event.senderFrame?.url ?? '')) {
        return { ok: false, extensions: [] }
      }
      const workspace = parseWorkspaceSession(input?.workspace)
      if (
        !workspace ||
        typeof input?.extensionId !== 'string' ||
        isWorkspaceSessionResetting(workspace.id) ||
        workspaceLockBlocks(workspace.id)
      ) {
        return { ok: false, extensions: [] }
      }
      return removeWorkspaceExtension(workspace.id, input.extensionId)
    }
  )

  ipcMain.handle(
    'workspace-extensions:open-page',
    async (event, input: { workspace?: unknown; extensionId?: unknown; path?: unknown }) => {
      if (!validateIPCSender(event) || !isCoreDocument(event.senderFrame?.url ?? '')) return false
      const workspace = parseWorkspaceSession(input?.workspace)
      const parent = BrowserWindow.fromWebContents(event.sender) ?? getMainWindow()
      if (
        !workspace ||
        !parent ||
        parent.isDestroyed() ||
        typeof input?.extensionId !== 'string' ||
        isWorkspaceSessionResetting(workspace.id) ||
        workspaceLockBlocks(workspace.id)
      ) {
        return false
      }
      await hydrateWorkspaceExtensions(workspace.id)
      return openWorkspaceExtensionPage(parent, workspace.id, input.extensionId, input.path)
    }
  )

  ipcMain.handle('browser-extensions:list', async (event) => {
    if (!validateIPCSender(event)) return []
    return listBrowserExtensions()
  })

  ipcMain.handle('browser-extensions:install-webstore', async (event, rawUrlOrId: unknown) => {
    if (!validateIPCSender(event)) {
      return {
        ok: false,
        error: pickLang('Yetkisiz istek.', 'Unauthorized request.'),
        extensions: []
      }
    }
    const parent = BrowserWindow.fromWebContents(event.sender) ?? getMainWindow()
    if (!parent || parent.isDestroyed() || typeof rawUrlOrId !== 'string') {
      return {
        ok: false,
        error: pickLang(
          'Geçersiz Chrome Web Mağazası bağlantısı veya kimliği.',
          'Invalid Chrome Web Store link or ID.'
        ),
        extensions: await listBrowserExtensions()
      }
    }
    return installExtensionFromChromeWebStore(parent, rawUrlOrId)
  })

  ipcMain.handle('browser-extensions:install-crx', async (event) => {
    if (!validateIPCSender(event)) {
      return {
        ok: false,
        error: pickLang('Yetkisiz istek.', 'Unauthorized request.'),
        extensions: []
      }
    }
    const parent = BrowserWindow.fromWebContents(event.sender) ?? getMainWindow()
    if (!parent || parent.isDestroyed()) {
      return {
        ok: false,
        error: pickLang('Pencere bulunamadı.', 'Window not found.'),
        extensions: await listBrowserExtensions()
      }
    }
    return installExtensionFromCrxFile(parent)
  })

  ipcMain.handle('browser-extensions:install-unpacked', async (event) => {
    if (!validateIPCSender(event)) {
      return {
        ok: false,
        error: pickLang('Yetkisiz istek.', 'Unauthorized request.'),
        extensions: []
      }
    }
    const parent = BrowserWindow.fromWebContents(event.sender) ?? getMainWindow()
    if (!parent || parent.isDestroyed()) {
      return {
        ok: false,
        error: pickLang('Pencere bulunamadı.', 'Window not found.'),
        extensions: await listBrowserExtensions()
      }
    }
    return installExtensionFromUnpackedFolder(parent)
  })

  ipcMain.handle(
    'browser-extensions:set-enabled',
    async (event, input: { extensionId?: unknown; enabled?: unknown }) => {
      if (!validateIPCSender(event) || typeof input?.extensionId !== 'string') {
        return { ok: false, extensions: [] }
      }
      return setBrowserExtensionEnabled(input.extensionId, Boolean(input.enabled))
    }
  )

  ipcMain.handle(
    'browser-extensions:set-pinned',
    async (event, input: { extensionId?: unknown; pinned?: unknown }) => {
      if (!validateIPCSender(event) || typeof input?.extensionId !== 'string') {
        return { ok: false, extensions: [] }
      }
      return setBrowserExtensionPinned(input.extensionId, Boolean(input.pinned))
    }
  )

  ipcMain.handle('browser-extensions:remove', async (event, extensionId: unknown) => {
    if (!validateIPCSender(event) || typeof extensionId !== 'string') {
      return { ok: false, extensions: [] }
    }
    return removeBrowserExtension(extensionId)
  })

  ipcMain.handle(
    'browser-extensions:open-action',
    async (
      event,
      input: { extensionId?: unknown; anchor?: { x?: unknown; y?: unknown } } | undefined
    ) => {
      if (!validateIPCSender(event) || typeof input?.extensionId !== 'string') return false
      const parent = BrowserWindow.fromWebContents(event.sender) ?? getMainWindow()
      if (!parent || parent.isDestroyed()) return false
      const anchor =
        typeof input.anchor?.x === 'number' && typeof input.anchor?.y === 'number'
          ? { x: input.anchor.x, y: input.anchor.y }
          : undefined
      return openBrowserExtensionAction(parent, input.extensionId, anchor)
    }
  )

  ipcMain.handle('browser-extensions:open-options', async (event, extensionId: unknown) => {
    if (!validateIPCSender(event) || typeof extensionId !== 'string') return false
    const parent = BrowserWindow.fromWebContents(event.sender) ?? getMainWindow()
    if (!parent || parent.isDestroyed()) return false
    return openBrowserExtensionOptions(parent, extensionId)
  })

  IPC_EVENTS_MAIN.openIncognitoWindow.handle(async (event, initialUrl) => {
    if (!validateIPCSender(event)) return false
    createIncognitoWindow(typeof initialUrl === 'string' ? initialUrl : undefined)
    return true
  })

  IPC_EVENTS_MAIN.resolveSiteIcon.handle(async (event, pageUrl) => {
    if (!validateIPCSender(event) || typeof pageUrl !== 'string' || pageUrl.length > 4096) {
      return null
    }
    return resolveSiteIcon(pageUrl)
  })

  IPC_EVENTS_MAIN.capturePageScreenshot.handle(async (event, opts) => {
    if (!validateIPCSender(event)) {
      return { ok: false, mode: 'visible', action: 'save', error: 'unauthorized' }
    }
    const mode = opts?.mode === 'region' ? 'region' : opts?.mode === 'full' ? 'full' : 'visible'
    const action = opts?.action === 'clipboard' ? 'clipboard' : 'save'
    if (mode === 'region' && !isCoreDocument(event.senderFrame?.url ?? '')) {
      return { ok: false, mode, action, error: 'unauthorized' }
    }
    const active = getActiveViewWebContents()
    if (!active) return { ok: false, mode, action, error: 'no-active-view' }
    ensureActiveViewShown()
    return captureScreenshotFromWebContents(active, {
      mode,
      action,
      region: opts?.region,
      previewPng: opts?.previewPng
    })
  })

  IPC_EVENTS_MAIN.webHighlightsList.handle(async (event) => {
    if (!validateIPCSender(event)) return []
    return listWebHighlights()
  })

  IPC_EVENTS_MAIN.webHighlightDelete.handle(async (event, id) => {
    if (!validateIPCSender(event) || typeof id !== 'string') return []
    return deleteWebHighlight(id)
  })

  IPC_EVENTS_MAIN.webHighlightsExportMd.handle(async (event, url) => {
    if (!validateIPCSender(event) || typeof url !== 'string') return null
    return exportUrlHighlightsMarkdown(url)
  })

  IPC_EVENTS_MAIN.readingListList.handle(async (event) => {
    if (!validateIPCSender(event)) return []
    return listReadingList()
  })

  IPC_EVENTS_MAIN.readingListSaveActive.handle(async (event) => {
    if (!validateIPCSender(event)) return null
    const active = getActiveViewWebContents()
    if (!active) return null
    return saveActivePageToReadingList(active)
  })

  IPC_EVENTS_MAIN.readingListOpenOffline.handle(async (event, id) => {
    if (!validateIPCSender(event) || typeof id !== 'string') return false
    return openOfflineReadingWindow(id)
  })

  IPC_EVENTS_MAIN.readingListToggleRead.handle(async (event, id) => {
    if (!validateIPCSender(event) || typeof id !== 'string') return []
    return toggleReadingListRead(id)
  })

  IPC_EVENTS_MAIN.readingListDelete.handle(async (event, id) => {
    if (!validateIPCSender(event) || typeof id !== 'string') return []
    return deleteReadingListItem(id)
  })

  IPC_EVENTS_MAIN.saveTabsCollection.handle(async (event, payload) => {
    if (!validateIPCSender(event)) return { folderId: null, linksAdded: 0 }
    const tabs = Array.isArray(payload?.tabs) ? payload.tabs : []
    const res = await saveTabsToNewCollection(payload?.folderName ?? '', tabs, (snapshot) => {
      ipcSenders.surfCollectionsChanged(snapshot)
    })
    return { folderId: res.folderId, linksAdded: res.linksAdded }
  })

  IPC_EVENTS_MAIN.togglePipActive.handle(async (event, rawPayload) => {
    if (!validateIPCSender(event)) return false
    const opts =
      typeof rawPayload === 'string'
        ? { viewId: rawPayload }
        : rawPayload && typeof rawPayload === 'object'
          ? rawPayload
          : {}
    if (opts.action === 'restore') {
      return restorePipView({ focusMain: true })
    }
    if (opts.action === 'focus') {
      return focusPipWindow()
    }
    const vm = getViewManager()
    const targetId = typeof opts.viewId === 'string' && opts.viewId ? opts.viewId : vm?.activeViewId
    const targetView = targetId ? vm?.views.get(targetId) : undefined
    if (targetView) {
      const res = await togglePipForView(targetView, {
        action: opts.action,
        videoFocus: opts.videoFocus
      })
      return res.active || (!res.active && res.viewId === null)
    }
    const active = getActiveViewWebContents()
    if (!active) return false
    return togglePictureInPictureOnWebContents(active)
  })

  IPC_EVENTS_MAIN.checkSurfUpdate.handle(async (event, force) => {
    if (!validateIPCSender(event)) {
      return {
        available: false,
        current: '',
        latest: '',
        url: 'https://nitorel.surf/#kurulum',
        notes: ''
      }
    }
    return checkForSurfUpdate(Boolean(force))
  })
}

export const ipcSenders = {
  openCheatSheet: () => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.openCheatSheet.sendToWebContents(window.webContents)
  },

  openChangelog: () => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.openChangelog.sendToWebContents(window.webContents)
  },

  openInvitePage: () => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.openInvitePage.sendToWebContents(window.webContents)
  },

  openFeedbackPage: () => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.openFeedbackPage.sendToWebContents(window.webContents)
  },

  openWelcomePage: () => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.openWelcomePage.sendToWebContents(window.webContents)
  },

  openShortcutsPage: () => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.openShortcutsPage.sendToWebContents(window.webContents)
  },

  openImporter: () => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.openImporter.sendToWebContents(window.webContents)
  },

  browserFocusChanged: (state: 'focused' | 'unfocused') => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.browserFocusChange.sendToWebContents(window.webContents, { state })
  },

  adBlockChanged: (partition: string, state: boolean) => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.adBlockerStateChange.sendToWebContents(window.webContents, { partition, state })
  },

  getPrompts: () => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.requestPrompts.sendToWebContents(window.webContents)
  },

  resetPrompt: (id: string) => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.resetPrompt.sendToWebContents(window.webContents, id)
  },

  updatePrompt: (id: string, content: string) => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.updatePrompt.sendToWebContents(window.webContents, { id, content })
  },

  toggleSidebar: (visible?: boolean) => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.toggleSidebar.sendToWebContents(window.webContents, visible)
  },

  toggleTabsPosition: () => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.toggleTabsPosition.sendToWebContents(window.webContents)
  },

  toggleTheme: () => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.toggleTheme.sendToWebContents(window.webContents)
  },

  openAgenda: () => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.openAgenda.sendToWebContents(window.webContents)
  },

  findInPage: () => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    window.webContents.focus()
    IPC_EVENTS_MAIN.findInPage.sendToWebContents(window.webContents)
  },

  printActivePage: () => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.printActivePage.sendToWebContents(window.webContents)
  },

  openInSidebar: (url: string) => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.openInSidebar.sendToWebContents(window.webContents, url)
  },

  copyActiveTabURL: () => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.copyActiveTabUrl.sendToWebContents(window.webContents)
  },

  createNewTab: () => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.createNewTab.sendToWebContents(window.webContents)
  },

  closeActiveTab: () => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.closeActiveTab.sendToWebContents(window.webContents)
  },

  openOasis: () => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.openOasis.sendToWebContents(window.webContents)
  },

  startScreenshotPicker: () => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.startScreenshotPicker.sendToWebContents(window.webContents)
  },

  extensionModeChange: (mode: 'horizontal' | 'vertical') => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.extensionModeChange.sendToWebContents(window.webContents, mode)
  },

  openHistory: () => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    window.webContents.focus()
    IPC_EVENTS_MAIN.openHistory.sendToWebContents(window.webContents)
  },

  openDownloads: () => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    window.webContents.focus()
    IPC_EVENTS_MAIN.openDownloads.sendToWebContents(window.webContents)
  },

  openTabSearch: () => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    window.webContents.focus()
    IPC_EVENTS_MAIN.openTabSearch.sendToWebContents(window.webContents)
  },

  openCommandPalette: () => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    window.webContents.focus()
    IPC_EVENTS_MAIN.openCommandPalette.sendToWebContents(window.webContents)
  },

  openReadingList: () => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    window.webContents.focus()
    IPC_EVENTS_MAIN.openReadingList.sendToWebContents(window.webContents)
  },

  openGlance: (rawUrl: string) => {
    const safeUrl = normalizeGlanceUrl(rawUrl)
    if (!safeUrl) return
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    window.webContents.focus()
    IPC_EVENTS_MAIN.openGlance.sendToWebContents(window.webContents, safeUrl)
  },

  toggleCompactMode: () => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.toggleCompactMode.sendToWebContents(window.webContents)
  },

  toggleSplitView: () => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.toggleSplitView.sendToWebContents(window.webContents)
  },

  switchWorkspaceIndex: (index: number) => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.switchWorkspaceIndex.sendToWebContents(window.webContents, index)
  },

  toggleRightSidebar: () => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.toggleRightSidebar.sendToWebContents(window.webContents)
  },

  toggleRightSidebarTab: (tab: RightSidebarTab) => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.toggleRightSidebarTab.sendToWebContents(window.webContents, tab)
  },

  reloadActiveTab: (force = false) => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.reloadActiveTab.sendToWebContents(window.webContents, force)
  },

  openDevTools: () => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.openDevTools.sendToWebContents(window.webContents)
  },

  openURL: (url: string, active: boolean, scopeId?: string) => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.openURL.sendToWebContents(window.webContents, { url, active, scopeId })
  },

  newWindowRequest: (details: NewWindowRequest) => {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.newWindowRequest.sendToWebContents(window.webContents, {
      url: details.url,
      disposition: details.disposition,
      webContentsId: details.webContentsId
    })
  },

  userConfigSettingsChange(settings: UserSettings) {
    // const window = getMainWindow()
    // if (!window) {
    //   log.error('Main window not found')
    //   return
    // }

    // notify all windows
    const webContentViews = getWebContentsViews()
    const windows = [getMainWindow(), getSettingsWindow(), ...webContentViews]
    windows.forEach((window) => {
      if (
        !window ||
        (window instanceof BrowserWindow ? window.isDestroyed() : window.webContents.isDestroyed())
      )
        return

      IPC_EVENTS_MAIN.userConfigSettingsChange.sendToWebContents(window.webContents, settings)
    })
  },

  surfCollectionsChanged(snapshot: SurfCollectionsSnapshot) {
    const mainWindow = getMainWindow()
    if (mainWindow && !mainWindow.isDestroyed()) {
      IPC_EVENTS_MAIN.surfCollectionsChanged.sendToWebContents(mainWindow.webContents, snapshot)
    }
    const webContentViews = getWebContentsViews()
    for (const view of webContentViews) {
      if (!view || view.webContents.isDestroyed()) continue
      const url = view.webContents.getURL()
      if (isResourceDocument(url)) {
        IPC_EVENTS_MAIN.surfCollectionsChanged.sendToWebContents(view.webContents, snapshot)
      }
    }
  },

  resetBackgroundImage() {
    const mainWindow = getMainWindow()
    if (!mainWindow) return
    IPC_EVENTS_MAIN.resetBackgroundImage.sendToWebContents(mainWindow.webContents)
  },

  importedFiles(files: string[]) {
    const mainWindow = getMainWindow()
    if (!mainWindow) return
    IPC_EVENTS_MAIN.importedFiles.sendToWebContents(mainWindow.webContents, files)
  },

  importBrowserHistory(type: BrowserType) {
    const mainWindow = getMainWindow()
    if (!mainWindow) return
    IPC_EVENTS_MAIN.importBrowserHistory.sendToWebContents(mainWindow.webContents, type)
  },

  importBrowserBookmarks(type: BrowserType) {
    const mainWindow = getMainWindow()
    if (!mainWindow) return
    IPC_EVENTS_MAIN.importBrowserBookmarks.sendToWebContents(mainWindow.webContents, type)
  },

  saveLink(url: string, spaceId?: string) {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.saveLink.sendToWebContents(window.webContents, { url, spaceId })
  },

  updateViewBounds(viewId: string, bounds: Electron.Rectangle) {
    const window = getMainWindow()
    if (!window) {
      log.error('Main window not found')
      return
    }

    IPC_EVENTS_MAIN.updateViewBounds.sendToWebContents(window.webContents, { viewId, bounds })
  }
}
