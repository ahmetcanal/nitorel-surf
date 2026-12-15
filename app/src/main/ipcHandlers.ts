import { isMac } from '@deta/utils/system'
import { app, BrowserWindow, dialog, session } from 'electron'
import path from 'path'
import { setAdblockerState, getAdblockerState, setAdblockSiteExempt } from './adblocker'
import {
  ensureActiveViewShown,
  getActiveViewWebContents,
  getMainWindow,
  getWebContentsViews
} from './mainWindow'
import { getUserConfig, updateUserConfig, updateUserConfigSettings } from './config'
import { handleDragStart } from './drag'
import {
  BrowserType,
  ElectronAppInfo,
  RightSidebarTab,
  SFFSResource,
  UserSettings
} from '@deta/types'
import { getPackageRelease, getPlatform, isDefaultBrowser } from './utils'
import { resolveContainedFile } from './pathPolicy'
import { isSafeResourceId } from './dragPolicy'
import { getWebRequestManager } from './webRequestManager'
import { updateTabOrientationMenuItem } from './appMenu'
import { createSettingsWindow, getSettingsWindow } from './settingsWindow'

import { IPC_EVENTS_MAIN, NewWindowRequest, type SurfCollectionsSnapshot } from '@deta/services/ipc'
import {
  getSurfCollections,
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
  showTrackedDownloadInFolder
} from './downloadManager'
import {
  applySpellcheckToSession,
  clearAllStoredPermissions,
  clearBrowsingData,
  listStoredPermissions,
  revokeStoredPermission
} from './privacyTools'
import { toggleReaderModeOnWebContents } from './readerMode'
import { normalizeGlanceUrl } from './glancePolicy'
import { createIncognitoWindow } from './incognitoWindow'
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
  toggleReadingListRead
} from './readingListStore'
import { togglePictureInPictureOnWebContents } from './pipTool'
import { checkForSurfUpdate } from './updateChecker'
import { getAppMenu } from './appMenu'

import fs from 'fs/promises'
import tokenManager from './token'
import { getAccount, signIn, signOut, syncRequest } from './nitorelAccount'
import {
  createMarksCollection,
  createMarksTask,
  editMarksCollection,
  getMarksAgenda,
  getMarksLibrary,
  MARKS_TASK_TITLE_MAX,
  saveLinkToMarksCollection,
  saveSelectionToMarks,
  saveToMarks,
  sendSelectionToDump,
  sendToDay,
  sendToDump,
  setMarksTaskDone
} from './nitorelBridge'
import { isNitorelApp, openNitorelApp } from './nitorelApps'
import {
  clipToMarks,
  getClipperSettings,
  notifyClip,
  openClipFolder,
  setClipperLocalFolder,
  updateClipperSettings
} from './nitorelClipper'
import { updateCachedSpaces } from './spaces'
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

// let prompts: EditablePrompt[] = []

export function setupIpc(backendRootPath: string) {
  setupIpcHandlers(backendRootPath)
}

// Authorize the real top frame, not merely a matching WebContents id or URL prefix.
export const validateIPCSender = (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => {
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
    if (!validateIPCSender(event)) return

    setAdblockerState(partition, state)
  })

  IPC_EVENTS_MAIN.getAdblockerState.handle(async (event, partition) => {
    if (!validateIPCSender(event)) return null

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

  IPC_EVENTS_MAIN.updateUserConfigSettings.on(async (event, settings) => {
    if (!validateIPCSender(event)) return

    const updatedSettings = updateUserConfigSettings(settings)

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
    if (!Array.isArray(urls) || typeof partition !== 'string' || !partition) return null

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
      return await signIn(getMainWindow() ?? undefined)
    } catch (err) {
      log.warn('Nitorel sign-in failed', err)
      return { error: String((err as Error)?.message ?? err) }
    }
  })

  IPC_EVENTS_MAIN.nitorelSignOut.handle(async (event) => {
    if (!validateIPCSender(event)) return getAccount()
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
        results: [{ target: 'marks' as const, ok: false, text: 'Açık sekme yok' }]
      }
    }
    const outcome = await clipToMarks(contents)
    notifyClip(outcome)
    return outcome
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
      title: 'Kırpıntıların kaydedileceği klasör',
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
  IPC_EVENTS_MAIN.nitorelCapture.handle(async (event, { target, text }) => {
    if (!validateIPCSender(event)) return { ok: false, reason: 'failed', detail: 'invalid_sender' }
    if (typeof text !== 'string') return { ok: false, reason: 'failed', detail: 'empty' }
    if (target === 'dump') return sendToDump(text)
    if (target === 'day') return sendToDay(text)
    if (target === 'marks') {
      const match = text.match(/https?:\/\/\S+/i)
      if (!match) return { ok: false, reason: 'failed', detail: 'no_link' }
      const note = text.replace(match[0], ' ').replace(/\s+/g, ' ').trim()
      return saveToMarks(match[0], note)
    }
    return { ok: false, reason: 'failed', detail: 'bad_target' }
  })

  IPC_EVENTS_MAIN.nitorelOpenApp.on((event, app) => {
    if (!validateIPCSender(event) || !isNitorelApp(app)) return
    openNitorelApp(app, (url) => ipcSenders.openInSidebar(url)).catch((error) => {
      log.error(`failed to open Nitorel app ${app}`, error)
    })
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
    const mode = opts?.mode === 'full' ? 'full' : 'visible'
    const action = opts?.action === 'clipboard' ? 'clipboard' : 'save'
    if (!validateIPCSender(event)) return { ok: false, mode, action, error: 'unauthorized' }
    const active = getActiveViewWebContents()
    if (!active) return { ok: false, mode, action, error: 'no-active-view' }
    ensureActiveViewShown()
    return captureScreenshotFromWebContents(active, { mode, action })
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

  IPC_EVENTS_MAIN.togglePipActive.handle(async (event) => {
    if (!validateIPCSender(event)) return false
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
