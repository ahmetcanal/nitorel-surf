import { ipcRenderer as documentIPC, webUtils as documentWebUtils } from 'electron'

import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'

import path from 'path'
import mime from 'mime-types'
import fetch from 'cross-fetch'

import { promises as fsp } from 'fs'
import {
  type EditablePrompt,
  type UserSettings,
  type RightSidebarTab,
  type DownloadRequestMessage,
  type DownloadUpdatedMessage,
  type DownloadDoneMessage,
  type DownloadPathResponseMessage,
  SettingsWindowTab,
  BrowserType,
  WebContentsViewAction,
  WebContentsViewEvent,
  WebContentsViewManagerActionType,
  WebContentsViewManagerActionPayloads,
  WebContentsViewActionPayloads,
  WebContentsViewActionType,
  WebContentsViewManagerAction,
  WebContentsViewManagerActionOutputs,
  WebContentsViewActionOutputs,
  RendererType,
  type ControlWindow
} from '@deta/types'

import {
  IPC_EVENTS_RENDERER,
  NewWindowRequest,
  OpenURL,
  setupMessagePortPrimary,
  type ShowOpenDialog,
  type NitorelSyncRequestPayload,
  type NitorelClipperSettings,
  SpaceBasicData
} from '@deta/services/ipc'

import { getUserConfig } from '../main/config'
import { initBackend } from './helpers/backend'
import type { MessagePortCallbackPrimary } from '@deta/services/messagePort'

const USER_DATA_PATH =
  process.argv.find((arg) => arg.startsWith('--userDataPath='))?.split('=')[1] ?? ''

const DISABLE_TAB_SWITCHING_SHORTCUTS = process.argv.includes('--disable-tab-switching-shortcuts')

const userConfig = getUserConfig(USER_DATA_PATH) // getConfig<UserConfig>(USER_DATA_PATH, 'user.json')

const PDFViewerEntryPoint =
  process.argv.find((arg) => arg.startsWith('--pdf-viewer-entry-point='))?.split('=')[1] || ''
const SettingsWindowEntrypoint =
  process.argv.find((arg) => arg.startsWith('--settings-window-entry-point='))?.split('=')[1] || ''

const webviewNewWindowHandlers: Record<number, (details: NewWindowRequest) => void> = {}

const messagePort = setupMessagePortPrimary()

const eventHandlers = {
  onOpenURL: (callback: (details: OpenURL) => void) => {
    return IPC_EVENTS_RENDERER.openURL.on((_, data) => {
      callback(data)
    })
  },

  onOpenOasis: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.openOasis.on((_) => {
      callback()
    })
  },

  onStartScreenshotPicker: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.startScreenshotPicker.on((_) => {
      callback()
    })
  },

  onOpenHistory: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.openHistory.on((_) => {
      callback()
    })
  },

  onOpenDownloads: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.openDownloads.on((_) => {
      callback()
    })
  },

  onOpenTabSearch: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.openTabSearch.on((_) => {
      callback()
    })
  },

  onOpenCommandPalette: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.openCommandPalette.on((_) => {
      callback()
    })
  },

  onOpenReadingList: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.openReadingList.on((_) => {
      callback()
    })
  },

  onOpenGlance: (callback: (url: string) => void) => {
    return IPC_EVENTS_RENDERER.openGlance.on((_, url) => {
      callback(url)
    })
  },

  onPipStateChanged: (callback: (payload: { viewId: string | null }) => void) => {
    const listener = (_: Electron.IpcRendererEvent, payload: { viewId: string | null }) => {
      callback(payload ?? { viewId: null })
    }
    ipcRenderer.on('pip:state-changed', listener)
    return () => ipcRenderer.removeListener('pip:state-changed', listener)
  },

  onBrowserExtensionsChanged: (callback: (extensions: unknown[]) => void) => {
    const listener = (_: Electron.IpcRendererEvent, extensions: unknown[]) => {
      callback(Array.isArray(extensions) ? extensions : [])
    }
    ipcRenderer.on('browser-extensions:changed', listener)
    return () => ipcRenderer.removeListener('browser-extensions:changed', listener)
  },

  onZenModeChanged: (callback: (active: boolean) => void) => {
    return IPC_EVENTS_RENDERER.zenModeChanged.on((_, active) => callback(active))
  },

  onToggleCompactMode: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.toggleCompactMode.on((_) => {
      callback()
    })
  },

  onToggleSplitView: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.toggleSplitView.on((_) => {
      callback()
    })
  },

  onPasswordSavePrompt: (
    callback: (prompt: {
      promptId: string
      origin: string
      hostname: string
      username: string
      isUpdate: boolean
    }) => void
  ) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      prompt: {
        promptId: string
        origin: string
        hostname: string
        username: string
        isUpdate: boolean
      }
    ) => callback(prompt)
    ipcRenderer.on('password-vault:save-prompt', handler)
    return () => ipcRenderer.removeListener('password-vault:save-prompt', handler)
  },

  onPasswordOpenPopover: (callback: () => void) => {
    const handler = () => callback()
    ipcRenderer.on('password-vault:open-popover', handler)
    return () => ipcRenderer.removeListener('password-vault:open-popover', handler)
  },

  onPasswordAutofillFeedback: (callback: (payload: { message: string }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: { message: string }) =>
      callback(payload)
    ipcRenderer.on('password-vault:feedback', handler)
    return () => ipcRenderer.removeListener('password-vault:feedback', handler)
  },

  onSwitchWorkspaceIndex: (callback: (index: number) => void) => {
    return IPC_EVENTS_RENDERER.switchWorkspaceIndex.on((_, index) => {
      callback(index)
    })
  },

  onToggleRightSidebar: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.toggleRightSidebar.on((_) => {
      callback()
    })
  },

  onToggleRightSidebarTab: (callback: (tab: RightSidebarTab) => void) => {
    return IPC_EVENTS_RENDERER.toggleRightSidebarTab.on((_, tab) => {
      callback(tab)
    })
  },

  onOpenCheatSheet: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.openCheatSheet.on((_) => {
      callback()
    })
  },

  onOpenChangelog: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.openChangelog.on((_) => {
      callback()
    })
  },

  onOpenInvitePage: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.openInvitePage.on((_) => {
      callback()
    })
  },

  onOpenDevtools: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.openDevTools.on((_) => {
      callback()
    })
  },

  onOpenFeedbackPage: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.openFeedbackPage.on((_) => {
      callback()
    })
  },

  onOpenShortcutsPage: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.openShortcutsPage.on((_) => {
      callback()
    })
  },

  onOpenWelcomePage: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.openWelcomePage.on((_) => {
      callback()
    })
  },

  onOpenImporter: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.openImporter.on((_) => {
      callback()
    })
  },

  onBrowserFocusChange: (callback: (state: 'focused' | 'unfocused') => void) => {
    return IPC_EVENTS_RENDERER.browserFocusChange.on((_, { state }) => {
      callback(state)
    })
  },

  onAdBlockerStateChange: (callback: (partition: string, state: boolean) => void) => {
    return IPC_EVENTS_RENDERER.adBlockerStateChange.on((_, { partition, state }) => {
      callback(partition, state)
    })
  },

  onRequestDownloadPath: (
    callback: (data: DownloadRequestMessage) => Promise<DownloadPathResponseMessage>
  ) => {
    return IPC_EVENTS_RENDERER.downloadRequest.on(async (_, data) => {
      const res = await callback(data)
      // TODO: refactor this to use the new event system
      ipcRenderer.send(`download-path-response-${data.id}`, res)
    })
  },

  onDownloadUpdated: (callback: (data: DownloadUpdatedMessage) => void) => {
    return IPC_EVENTS_RENDERER.downloadUpdated.on((_, data) => {
      callback(data)
    })
  },

  onDownloadDone: (callback: (data: DownloadDoneMessage) => void) => {
    return IPC_EVENTS_RENDERER.downloadDone.on((_, data) => {
      callback(data)
    })
  },

  onUserConfigSettingsChange: (callback: (settings: UserSettings) => void) => {
    return IPC_EVENTS_RENDERER.userConfigSettingsChange.on((_, settings) => {
      userConfig.settings = settings
      callback(settings)
    })
  },

  onGetPrompts: (callback: () => Promise<EditablePrompt[]>) => {
    return IPC_EVENTS_RENDERER.requestPrompts.on(async (_event) => {
      const prompts = await callback()

      IPC_EVENTS_RENDERER.setPrompts.send(prompts)
    })
  },

  onUpdatePrompt: (callback: (id: string, content: string) => void) => {
    return IPC_EVENTS_RENDERER.updatePrompt.on((_, { id, content }) => {
      callback(id, content)
    })
  },

  onResetPrompt: (callback: (id: string) => void) => {
    return IPC_EVENTS_RENDERER.resetPrompt.on((_, id) => {
      callback(id)
    })
  },

  // Used by the Settings page
  onSetPrompts: (callback: (prompts: EditablePrompt[]) => void) => {
    return IPC_EVENTS_RENDERER.setPrompts.on((_, prompts) => {
      callback(prompts)
    })
  },

  onToggleSidebar: (callback: (visible?: boolean) => void) => {
    return IPC_EVENTS_RENDERER.toggleSidebar.on((_, visible) => {
      callback(visible)
    })
  },

  onToggleTabsPosition: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.toggleTabsPosition.on((_) => {
      callback()
    })
  },

  onToggleTheme: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.toggleTheme.on((_) => {
      callback()
    })
  },

  onOpenInSidebar: (callback: (url: string) => void) => {
    return IPC_EVENTS_RENDERER.openInSidebar.on((_, url) => {
      callback(url)
    })
  },

  onOpenAgenda: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.openAgenda.on((_) => {
      callback()
    })
  },

  onFindInPage: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.findInPage.on((_) => {
      callback()
    })
  },

  onPrintActivePage: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.printActivePage.on((_) => {
      callback()
    })
  },

  onPageZoom: (callback: (direction: 'in' | 'out' | 'reset') => void) => {
    return IPC_EVENTS_RENDERER.pageZoom.on((_, direction) => {
      callback(direction)
    })
  },

  onCopyActiveTabURL: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.copyActiveTabUrl.on((_) => {
      callback()
    })
  },

  onCreateNewTab: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.createNewTab.on((_) => {
      callback()
    })
  },

  onCloseActiveTab: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.closeActiveTab.on((_) => {
      callback()
    })
  },

  onReloadActiveTab: (callback: (force: boolean) => void) => {
    return IPC_EVENTS_RENDERER.reloadActiveTab.on((_, force) => {
      callback(force)
    })
  },

  onTrackpadScrollStart: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.trackpadScrollStart.on((_) => {
      callback()
    })
  },

  onTrackpadScrollStop: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.trackpadScrollStop.on((_) => {
      callback()
    })
  },

  onNewWindowRequest: (callback: (details: NewWindowRequest) => void) => {
    return IPC_EVENTS_RENDERER.newWindowRequest.on((_, details) => {
      if (!details.webContentsId) {
        callback(details)
        return
      }

      const handler = webviewNewWindowHandlers[details.webContentsId]
      if (handler) {
        handler(details)
      } else {
        console.warn(
          `No new window handler for webContentsId ${details.webContentsId}, using default handler.`
        )
        callback(details)
      }
    })
  },

  onResetBackgroundImage: (callback: () => void) => {
    return IPC_EVENTS_RENDERER.resetBackgroundImage.on((_) => {
      callback()
    })
  },

  onImportedFiles: (callback: (files: File[]) => void) => {
    return IPC_EVENTS_RENDERER.importedFiles.on(async (_, filePaths) => {
      try {
        const files = await Promise.all(
          filePaths.map(async (filePath) => {
            const fileBuffer = await fsp.readFile(filePath)
            const fileName = path.basename(filePath)
            const fileType = mime.lookup(fileName.toLowerCase()) || 'application/octet-stream'
            return new File([Uint8Array.from(fileBuffer)], fileName, {
              type: fileType
            })
          })
        )

        callback(files)
      } catch (err) {
        console.error('Failed to import files: ', err)
      }
    })
  },

  onImportBrowserHistory: (callback: (type: BrowserType) => void) => {
    return IPC_EVENTS_RENDERER.importBrowserHistory.on(async (_, type) => {
      try {
        callback(type)
      } catch (err) {
        console.error('Failed to import files: ', err)
      }
    })
  },

  onImportBrowserBookmarks: (callback: (type: BrowserType) => void) => {
    return IPC_EVENTS_RENDERER.importBrowserBookmarks.on(async (_, type) => {
      try {
        callback(type)
      } catch (err) {
        console.error('Failed to import files: ', err)
      }
    })
  },

  onSaveLink: (callback: (url: string, spaceId?: string) => void) => {
    return IPC_EVENTS_RENDERER.saveLink.on((_, { url, spaceId }) => {
      callback(url, spaceId)
    })
  },

  onUpdateViewBounds: (callback: (viewId: string, bounds: Electron.Rectangle) => void) => {
    return IPC_EVENTS_RENDERER.updateViewBounds.on((_, { viewId, bounds }) => {
      callback(viewId, bounds)
    })
  },

  onWebContentsViewEvent: (callback: (event: WebContentsViewEvent) => void) => {
    return IPC_EVENTS_RENDERER.webContentsViewEvent.on((_, event) => {
      callback(event)
    })
  },

  webContentsViewManagerAction: <T extends WebContentsViewManagerActionType>(
    type: T,
    ...args: WebContentsViewManagerActionPayloads[T] extends undefined
      ? []
      : [payload: WebContentsViewManagerActionPayloads[T]]
  ) => {
    const action = { type, payload: args[0] } as WebContentsViewManagerAction
    return IPC_EVENTS_RENDERER.webContentsViewManagerAction.invoke(action) as Promise<
      WebContentsViewManagerActionOutputs[T]
    >
  },

  onMessagePort: (callback: MessagePortCallbackPrimary) => {
    messagePort.onMessage(callback)
  }
}

const api = {
  disableTabSwitchingShortcuts: DISABLE_TAB_SWITCHING_SHORTCUTS,
  SettingsWindowEntrypoint: SettingsWindowEntrypoint,
  PDFViewerEntryPoint: PDFViewerEntryPoint,

  postMessageToView(portId: string, message: any) {
    messagePort.postMessage(portId, message)
  },

  createToken: (data: any) => {
    return IPC_EVENTS_RENDERER.tokenCreate.invoke(data)
  },

  screenshotPage: (rect: { x: number; y: number; width: number; height: number }) => {
    return IPC_EVENTS_RENDERER.screenshotPage.invoke(rect)
  },

  captureWebContents: () => {
    return IPC_EVENTS_RENDERER.captureWebContents.invoke()
  },

  showOpenDialog: async (options: ShowOpenDialog['payload']) => {
    try {
      const filePaths = await IPC_EVENTS_RENDERER.showOpenDialog.invoke(options)
      if (!filePaths) return null

      const files = await Promise.all(
        filePaths.map(async (filePath) => {
          const fileBuffer = await fsp.readFile(filePath)
          const fileName = path.basename(filePath)
          const fileType = mime.lookup(fileName.toLowerCase()) || 'application/octet-stream'
          return new File([fileBuffer as BlobPart], fileName, {
            type: fileType
          })
        })
      )

      return files
    } catch (err) {
      console.error('Failed to import files: ', err)
    }
    return IPC_EVENTS_RENDERER.showOpenDialog.invoke(options)
  },

  getAdblockerState: (partition: string) => {
    return IPC_EVENTS_RENDERER.getAdblockerState.invoke(partition)
  },

  setAdblockerState: (partition: string, state: boolean) => {
    IPC_EVENTS_RENDERER.setAdblockerState.send({ partition, state })
  },

  restartApp: () => {
    IPC_EVENTS_RENDERER.restartApp.send()
  },

  updateTrafficLightsVisibility: (visible: boolean) => {
    IPC_EVENTS_RENDERER.updateTrafficLights.send(visible)
  },

  controlWindow: (action: ControlWindow) => {
    IPC_EVENTS_RENDERER.controlWindow.send(action)
  },

  openSettings: (tab?: SettingsWindowTab) => {
    IPC_EVENTS_RENDERER.openSettings.send(tab)
  },

  registerNewWindowHandler: (
    webContentsId: number,
    callback: (details: NewWindowRequest) => void
  ) => {
    webviewNewWindowHandlers[webContentsId] = callback
  },

  unregisterNewWindowHandler: (webContentsId: number) => {
    if (webviewNewWindowHandlers[webContentsId]) {
      delete webviewNewWindowHandlers[webContentsId]
    }
  },

  fetchAsDataURL: async (url: string) => {
    try {
      const response = await fetch(url)
      const arrayBuffer = await response.arrayBuffer()
      const type = response.headers.get('Content-Type')
      const base64 = Buffer.from(arrayBuffer).toString('base64')
      const dataUrl = `data:${type};base64,${base64}`
      return dataUrl
    } catch (error) {
      throw error
    }
  },

  fetchRemoteBlob: (url: string) => {
    return fetch(url)
      .then(async (res) => {
        return [res.headers.get('Content-Type'), await res.arrayBuffer()]
      })
      .then(([type, buffer]) => {
        if (!type || typeof type !== 'string') {
          type = 'application/octet-stream'
        }
        if (!buffer) {
          throw new Error('Failed to fetch remote blob: no data received')
        }

        return new Blob([buffer], {
          type
        })
      })
  },

  openResourceLocally: (resourceId: string) => {
    IPC_EVENTS_RENDERER.openResourceLocally.send(resourceId)
  },

  exportResource: (resourceId: string) => {
    IPC_EVENTS_RENDERER.exportResource.send(resourceId)
  },

  fetchHTMLFromRemoteURL: async (url: string, opts?: RequestInit) => {
    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/58.0.3029.110 Safari/537.36',
          'Content-Type': 'text/html',
          ...(opts?.headers ?? {})
        },
        ...opts
      })
      const html = await response.text()

      return html
    } catch (error) {
      throw error
    }
  },

  fetchJSON: async (input: string | URL | Request, init?: RequestInit | undefined) => {
    try {
      const response = await fetch(input, init)
      return response.json()
    } catch (error) {
      throw error
    }
  },

  localDocumentsReady: () => {
    IPC_EVENTS_RENDERER.localDocumentsReady.send()
  },

  appIsReady: () => {
    IPC_EVENTS_RENDERER.appReady.send()
  },

  getUserConfig: () => userConfig,

  startDrag: (resourceId: string, filePath: string, fileType: string) => {
    IPC_EVENTS_RENDERER.startDrag.send({ resourceId, filePath, fileType })
  },

  toggleZenMode: () => IPC_EVENTS_RENDERER.zenModeToggle.send(),
  exitZenMode: () => IPC_EVENTS_RENDERER.zenModeExit.send(),

  getUserConfigSettings: () => userConfig.settings,

  updateUserConfigSettings: async (settings: Partial<UserSettings>) => {
    IPC_EVENTS_RENDERER.updateUserConfigSettings.send(settings)
  },

  openURL: (url: string, active: boolean, scopeId?: string) => {
    IPC_EVENTS_RENDERER.openURL.send({ url, active, scopeId })
  },

  openInvitePage: () => {
    IPC_EVENTS_RENDERER.openInvitePage.send()
  },

  updateInitializedTabs: async (value: boolean) => {
    IPC_EVENTS_RENDERER.updateInitializedTabs.send(value)
  },

  getAppInfo: () => {
    return IPC_EVENTS_RENDERER.getAppInfo.invoke()
  },

  interceptRequestsHeaders: (_urls: string[], _partition: string) => {
    // return IPC_EVENTS_RENDERER.interceptRequestHeaders.invoke({ urls, partition })
    return new Promise((_, reject) => reject())
  },

  useAsDefaultBrowser: () => {
    IPC_EVENTS_RENDERER.useAsDefaultBrowser.send()
  },

  isDefaultBrowser: () => {
    return IPC_EVENTS_RENDERER.isDefaultBrowser.invoke()
  },

  nitorelAccount: () => IPC_EVENTS_RENDERER.nitorelAccountGet.invoke(),
  nitorelCapture: (target: 'dump' | 'marks' | 'day', text: string, list?: string) =>
    IPC_EVENTS_RENDERER.nitorelCapture.invoke({ target, text, ...(list ? { list } : {}) }),
  nitorelDumpOptions: () => IPC_EVENTS_RENDERER.nitorelDumpOptions.invoke(),
  nitorelOpenApp: (app: 'dump' | 'marks' | 'day', target: 'sidebar' | 'tab' = 'sidebar') =>
    IPC_EVENTS_RENDERER.nitorelOpenApp.send({ app, target }),
  getSearchSuggestions: (query: string) => IPC_EVENTS_RENDERER.getSearchSuggestions.invoke(query),
  aiSummarizeKeyStatus: () => IPC_EVENTS_RENDERER.aiSummarizeKeyStatus.invoke(),
  aiSummarizeKeySave: (apiKey: string) => IPC_EVENTS_RENDERER.aiSummarizeKeySave.invoke(apiKey),
  aiSummarizeKeyClear: () => IPC_EVENTS_RENDERER.aiSummarizeKeyClear.invoke(),
  aiCustomStatus: (): Promise<{
    provider: 'default' | 'gemini' | 'openai-compatible'
    baseUrl: string
    model: string
    hasApiKey: boolean
    activeProfileId?: string
    profiles?: Array<{
      id: string
      name: string
      baseUrl: string
      model: string
      hasApiKey: boolean
    }>
  }> => ipcRenderer.invoke('surf-ai-custom:status'),
  aiCustomSave: (input: {
    provider?: 'default' | 'gemini' | 'openai-compatible'
    baseUrl?: string
    model?: string
    apiKey?: string
    clearApiKey?: boolean
  }): Promise<{
    ok: boolean
    error?: string
    status?: {
      provider: 'default' | 'gemini' | 'openai-compatible'
      baseUrl: string
      model: string
      hasApiKey: boolean
      activeProfileId?: string
      profiles?: Array<{
        id: string
        name: string
        baseUrl: string
        model: string
        hasApiKey: boolean
      }>
    }
  }> => ipcRenderer.invoke('surf-ai-custom:save', input),
  aiCustomProfileUpsert: (input: {
    id?: string
    name: string
    baseUrl: string
    model: string
    apiKey?: string
    clearApiKey?: boolean
    activate?: boolean
  }) => ipcRenderer.invoke('surf-ai-custom:profile-upsert', input),
  aiCustomProfileActivate: (profileId: string) =>
    ipcRenderer.invoke('surf-ai-custom:profile-activate', profileId),
  aiCustomProfileDelete: (profileId: string) =>
    ipcRenderer.invoke('surf-ai-custom:profile-delete', profileId),
  aiCustomFetchModels: (override?: {
    baseUrl?: string
    apiKey?: string
  }): Promise<{ ok: boolean; models: string[]; error?: string }> =>
    ipcRenderer.invoke('surf-ai-custom:models', override),
  aiCustomTest: (override?: {
    baseUrl?: string
    model?: string
    apiKey?: string
  }): Promise<{ ok: boolean; models: string[]; message: string }> =>
    ipcRenderer.invoke('surf-ai-custom:test', override),
  aiCustomChat: (input: {
    messages: Array<{ role: 'user' | 'assistant'; content: string }>
    context?: { kind: 'page' | 'selection' | 'multi-tab'; text: string; title?: string } | null
  }): Promise<{ ok: true; answer: string; model: string } | { ok: false; error: string }> =>
    ipcRenderer.invoke('surf-ai-custom:chat', input),
  aiCustomChatStream: (input: {
    requestId: string
    profileId?: string
    messages: Array<{ role: 'user' | 'assistant'; content: string }>
    context?: { kind: 'page' | 'selection' | 'multi-tab'; text: string; title?: string } | null
  }): Promise<{ ok: true; answer: string; model: string } | { ok: false; error: string }> =>
    ipcRenderer.invoke('surf-ai-custom:chat-stream', input),
  aiCustomChatStreamAbort: (requestId: string) =>
    ipcRenderer.invoke('surf-ai-custom:chat-stream-abort', requestId),
  onAiCustomStreamChunk: (
    handler: (payload: { requestId: string; delta: string }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      payload: { requestId: string; delta: string }
    ) => {
      if (payload && typeof payload.requestId === 'string' && typeof payload.delta === 'string') {
        handler(payload)
      }
    }
    ipcRenderer.on('surf-ai-custom:stream-chunk', listener)
    return () => ipcRenderer.removeListener('surf-ai-custom:stream-chunk', listener)
  },
  aiCustomExtractContext: (
    sourceId: string,
    kind: 'page' | 'selection'
  ): Promise<
    | {
        ok: true
        kind: 'page' | 'selection'
        text: string
        title: string
        truncated: boolean
        sourceLength: number
      }
    | { ok: false; message: string }
  > => ipcRenderer.invoke('surf-ai-custom:extract-context', { sourceId, kind }),
  aiCustomExtractMultiTab: (sourceIds: string[]) =>
    ipcRenderer.invoke('surf-ai-custom:extract-multi-tab', { sourceIds }),
  surfAssistantAttachMultiTab: (assistantViewId: string, text: string, title?: string) =>
    ipcRenderer.invoke('surf-assistant:attach-multi-tab', { assistantViewId, text, title }),
  exportSettingsBundle: () => ipcRenderer.invoke('settings-bundle:export'),
  importSettingsBundle: () => ipcRenderer.invoke('settings-bundle:import'),
  exportThemeBundle: () => ipcRenderer.invoke('theme-bundle:export'),
  importThemeBundle: () => ipcRenderer.invoke('theme-bundle:import'),
  exportHighlightsToLocalVault: (urlFilter?: string) =>
    ipcRenderer.invoke('clipper:export-highlights-to-local', urlFilter),
  nitorelMarksAgenda: () => IPC_EVENTS_RENDERER.nitorelMarksAgenda.invoke(),
  nitorelMarksProjectCreate: (input: { version: number; title: string; due_date: string | null }) =>
    IPC_EVENTS_RENDERER.nitorelMarksProjectCreate.invoke(input),
  nitorelMarksTaskDone: (input: {
    version: number
    project_id: string
    id: string
    done: boolean
  }) => IPC_EVENTS_RENDERER.nitorelMarksTaskDone.invoke(input),
  nitorelMarksTaskCreate: (input: {
    version: number
    project_id: string
    title: string
    due_date: string | null
  }) => IPC_EVENTS_RENDERER.nitorelMarksTaskCreate.invoke(input),
  nitorelMarksLibrary: (opts?: { collection?: string; q?: string; offset?: number }) =>
    IPC_EVENTS_RENDERER.nitorelMarksLibrary.invoke(opts),
  nitorelMarksCollectionCreate: (input: {
    revision: number
    name: string
    parentId?: string | null
    color?: string
  }) => IPC_EVENTS_RENDERER.nitorelMarksCollectionCreate.invoke(input),
  nitorelMarksCollectionEdit: (input: {
    revision: number
    id: string
    name: string
    parentId?: string | null
    color?: string
  }) => IPC_EVENTS_RENDERER.nitorelMarksCollectionEdit.invoke(input),
  nitorelMarksSaveToCollection: (input: {
    url: string
    title?: string
    note?: string
    collectionId: string
  }) => IPC_EVENTS_RENDERER.nitorelMarksSaveToCollection.invoke(input),
  exportPortableBackup: (
    tabs: Array<{ workspace: string; url: string; title: string }>
  ): Promise<boolean> => ipcRenderer.invoke('portable-backup:export', tabs),
  restorePortableBackup: (): Promise<boolean> => ipcRenderer.invoke('portable-backup:restore'),
  enableSurfAutoSync: (state: unknown): Promise<{ enabled: boolean; message: string }> =>
    ipcRenderer.invoke('surf-state:auto-enable', state),
  tickSurfAutoSync: (
    state: unknown
  ): Promise<{
    enabled: boolean
    message: string
    repoPull?: { before: string[]; after: string[] }
  }> => ipcRenderer.invoke('surf-state:auto-tick', state),
  checkSurfRepoPull: (proposal: { before: string[]; after: string[] }): Promise<boolean> =>
    ipcRenderer.invoke('surf-state:auto-repo-pull-check', proposal),
  stopSurfAutoSync: (): Promise<{ enabled: boolean; message: string }> =>
    ipcRenderer.invoke('surf-state:auto-stop'),
  saveSurfCloudState: (state: unknown): Promise<boolean> =>
    ipcRenderer.invoke('surf-state:cloud-save', state),
  beginSurfLayoutRestore: (): Promise<
    | (ReturnType<typeof import('../main/surfStatePolicy').normalizeSurfState> & {
        identities: import('../main/surfStableIdentity').IdentityMap
      })
    | null
  > => ipcRenderer.invoke('surf-state:layout-begin'),
  checkSurfLayoutRestore: (): Promise<boolean> => ipcRenderer.invoke('surf-state:layout-check'),
  finishSurfLayoutRestore: (
    summary: string,
    identities?: import('../main/surfStableIdentity').IdentityMap
  ): Promise<boolean> => ipcRenderer.invoke('surf-state:layout-finish', summary, identities),
  restoreSurfCloudCollections: (): Promise<boolean> =>
    ipcRenderer.invoke('surf-state:cloud-restore-collections'),
  downloadSurfCloudState: (): Promise<boolean> => ipcRenderer.invoke('surf-state:cloud-download'),
  surfSyncEncryption: (
    action: 'status' | 'unlock' | 'reset' | 'forget',
    passphrase?: string,
    state?: unknown
  ): Promise<{ ok: true; state: 'new' | 'locked' | 'on' } | { ok: false; error: string }> =>
    ipcRenderer.invoke('surf-state:e2ee', action, passphrase, state),
  surfCollectionsGet: () => IPC_EVENTS_RENDERER.surfCollectionsGet.invoke(),
  surfCollectionsMutate: (
    input: Parameters<typeof IPC_EVENTS_RENDERER.surfCollectionsMutate.invoke>[0]
  ) => IPC_EVENTS_RENDERER.surfCollectionsMutate.invoke(input),
  onSurfCollectionsChanged: (
    cb: (snapshot: Parameters<typeof IPC_EVENTS_RENDERER.surfCollectionsChanged.send>[0]) => void
  ) =>
    IPC_EVENTS_RENDERER.surfCollectionsChanged.on((_, snapshot) => {
      cb(snapshot)
    }),
  nitorelSelectionSaveDump: (input: {
    quote: string
    title: string
    url: string
    operationId: string
  }) => IPC_EVENTS_RENDERER.nitorelSelectionSaveDump.invoke(input),
  nitorelSelectionSaveMarks: (input: {
    quote: string
    title: string
    url: string
    comment?: string
    collectionId?: string | null
    location?: { exact: string; prefix: string; suffix: string; unambiguous: boolean } | null
    operationId: string
  }) => IPC_EVENTS_RENDERER.nitorelSelectionSaveMarks.invoke(input),
  sendSelectionOverlayUpdate: (
    payload: Parameters<typeof IPC_EVENTS_RENDERER.selectionOverlayUpdate.send>[0]
  ) => IPC_EVENTS_RENDERER.selectionOverlayUpdate.send(payload),
  onSelectionOverlayAction: (
    cb: (payload: Parameters<typeof IPC_EVENTS_RENDERER.selectionOverlayAction.send>[0]) => void
  ) =>
    IPC_EVENTS_RENDERER.selectionOverlayAction.on((_, payload) => {
      cb(payload)
    }),
  nitorelSignIn: () => IPC_EVENTS_RENDERER.nitorelSignIn.invoke(),
  nitorelSignOut: () => IPC_EVENTS_RENDERER.nitorelSignOut.invoke(),
  nitorelSync: (req: NitorelSyncRequestPayload) => IPC_EVENTS_RENDERER.nitorelSync.invoke(req),
  surfAssistantAttach: (
    targetId: string,
    sourceId: string,
    kind: 'page' | 'selection'
  ): Promise<{ ok: boolean; message: string }> =>
    ipcRenderer.invoke('surf-assistant:attach', { targetId, sourceId, kind }),
  nitorelClip: () => IPC_EVENTS_RENDERER.nitorelClip.invoke(),
  nitorelClipperSettings: () => IPC_EVENTS_RENDERER.nitorelClipperSettingsGet.invoke(),
  nitorelClipperSettingsUpdate: (patch: Partial<NitorelClipperSettings>) =>
    IPC_EVENTS_RENDERER.nitorelClipperSettingsSet.invoke(patch),
  nitorelClipPickFolder: () => IPC_EVENTS_RENDERER.nitorelClipPickFolder.invoke(),
  nitorelClipOpenFolder: () => IPC_EVENTS_RENDERER.nitorelClipOpenFolder.invoke(),

  // Used by the Settings page
  getPrompts: () => {
    IPC_EVENTS_RENDERER.requestPrompts.send()
  },

  // Used by the Settings page
  updatePrompt: (id: string, content: string) => {
    IPC_EVENTS_RENDERER.updatePrompt.send({ id, content })
  },

  // Used by the Settings page
  resetPrompt: (id: string) => {
    IPC_EVENTS_RENDERER.resetPrompt.send(id)
  },

  copyToClipboard: async (content: string): Promise<void> => {
    try {
      await IPC_EVENTS_RENDERER.clipboardWriteText.invoke(content)
    } catch (err) {
      console.error('Failed to copy: ', err)
    }
  },

  readClipboardText: async (): Promise<string> => {
    try {
      return (await IPC_EVENTS_RENDERER.clipboardReadText.invoke()) ?? ''
    } catch {
      return ''
    }
  },

  setLocationBarEditing: (editing: boolean) => {
    ipcRenderer.send('location-bar:editing', Boolean(editing))
  },

  onLocationBarPasteAndGo: (callback: (text: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, text: unknown) => {
      if (typeof text === 'string' && text.trim()) callback(text)
    }
    ipcRenderer.on('location-bar:paste-and-go', listener)
    return () => ipcRenderer.removeListener('location-bar:paste-and-go', listener)
  },

  showAppMenuPopup: () => {
    IPC_EVENTS_RENDERER.showAppMenuPopup.send()
  },

  resetBackgroundImage: async () => {
    IPC_EVENTS_RENDERER.resetBackgroundImage.send()
  },

  setActiveTab: (webContentsId: number) => {
    IPC_EVENTS_RENDERER.setActiveTabWebContentsId.send(webContentsId)
  },

  closeTab: (webContentsId: number) => {
    IPC_EVENTS_RENDERER.closeTabWebContentsId.send(webContentsId)
  },

  updateSpacesList: async (data: SpaceBasicData[]) => {
    IPC_EVENTS_RENDERER.updateSpacesList.send(data)
  },

  focusMainRenderer: () => {
    IPC_EVENTS_RENDERER.focusMainRenderer.send()
  },

  clearBrowsingData: (options: {
    cache?: boolean
    cookies?: boolean
    siteStorage?: boolean
    permissions?: boolean
  }) => IPC_EVENTS_RENDERER.privacyClearBrowsingData.invoke(options),

  listStoredPermissions: () => IPC_EVENTS_RENDERER.privacyListPermissions.invoke(),

  revokeStoredPermission: (sessionId: string, origin: string, permission: string) =>
    IPC_EVENTS_RENDERER.privacyRevokePermission.invoke({ sessionId, origin, permission }),

  clearAllStoredPermissions: () => IPC_EVENTS_RENDERER.privacyClearAllPermissions.invoke(),

  setAdblockSiteExempt: (host: string, exempt: boolean) =>
    IPC_EVENTS_RENDERER.adblockSiteSetExempt.invoke({ host, exempt }),

  listDownloads: () => IPC_EVENTS_RENDERER.downloadsList.invoke(),

  cancelDownload: (id: string) => IPC_EVENTS_RENDERER.downloadCancel.invoke(id),

  pauseDownload: (id: string) => IPC_EVENTS_RENDERER.downloadPause.invoke(id),

  resumeDownload: (id: string) => IPC_EVENTS_RENDERER.downloadResume.invoke(id),

  retryDownload: (id: string) => IPC_EVENTS_RENDERER.downloadRetry.invoke(id),

  startDownloadDrag: (id: string) => ipcRenderer.send('download:start-drag', id),

  showDownloadInFolder: (id: string) => IPC_EVENTS_RENDERER.downloadShowInFolder.invoke(id),

  openDownloadFile: (id: string) => IPC_EVENTS_RENDERER.downloadOpenFile.invoke(id),

  clearFinishedDownloads: () => IPC_EVENTS_RENDERER.downloadsClearFinished.invoke(),

  toggleReaderMode: () => IPC_EVENTS_RENDERER.toggleReaderModeActive.invoke(),

  workspaceLockStatus: (workspace: {
    id: string
    name: string
  }): Promise<'locked' | 'unlocked' | 'error'> =>
    ipcRenderer.invoke('workspace-lock:status', workspace),
  workspaceLockAction: (input: {
    id: string
    name: string
    action: 'open' | 'reset' | 'set' | 'remove'
    url?: string
    password?: string
    newPassword?: string
  }): Promise<boolean> => ipcRenderer.invoke('workspace-lock:action', input),

  passwordVaultStatus: (): Promise<{
    encryptionAvailable: boolean
    backendLabel: string
    count: number
    clis: { bw: boolean; op: boolean }
  } | null> => ipcRenderer.invoke('password-vault:status'),

  passwordVaultList: (): Promise<
    Array<{
      id: string
      origin: string
      username: string
      title: string
      note: string
      createdAt: string
      updatedAt: string
      lastUsedAt?: string
      source?: 'local' | 'bw' | 'op'
    }>
  > => ipcRenderer.invoke('password-vault:list'),

  passwordVaultSave: (input: {
    id?: string
    origin: string
    username: string
    password: string
    title?: string
    note?: string
  }): Promise<
    | {
        ok: true
        entry: {
          id: string
          origin: string
          username: string
          title: string
          note: string
          createdAt: string
          updatedAt: string
        }
        status: 'added' | 'updated'
      }
    | { ok: false; error: string }
  > => ipcRenderer.invoke('password-vault:save', input),

  passwordVaultDelete: (id: string): Promise<boolean> =>
    ipcRenderer.invoke('password-vault:delete', id),

  passwordVaultReveal: (id: string): Promise<string | null> =>
    ipcRenderer.invoke('password-vault:reveal', id),

  passwordVaultCopy: (id: string): Promise<boolean> =>
    ipcRenderer.invoke('password-vault:copy', id),

  passwordVaultGenerate: (opts?: { length?: number; symbols?: boolean }): Promise<string | null> =>
    ipcRenderer.invoke('password-vault:generate', opts),

  passwordVaultConfirmPrompt: (
    promptId: string,
    username?: string
  ): Promise<{ ok: boolean; status?: 'added' | 'updated'; error?: string }> =>
    ipcRenderer.invoke('password-vault:confirm-prompt', { promptId, username }),

  passwordVaultDismissPrompt: (promptId: string): Promise<void> =>
    ipcRenderer.invoke('password-vault:dismiss-prompt', promptId),

  passwordVaultForActivePage: (): Promise<{
    origin: string | null
    hostname: string | null
    entries: Array<{
      id: string
      origin: string
      username: string
      title: string
      note: string
      createdAt: string
      updatedAt: string
      lastUsedAt?: string
      source?: 'local' | 'bw' | 'op'
    }>
    hasContactProfile: boolean
    encryptionAvailable: boolean
    cliMessage?: string | null
  }> => ipcRenderer.invoke('password-vault:for-active-page'),

  passwordVaultTriggerAutofill: (): Promise<{
    action: 'filled' | 'popover' | 'unsupported'
    origin?: string
    username?: string
  }> => ipcRenderer.invoke('password-vault:trigger-autofill'),

  passwordVaultFillEntry: (
    entryId: string,
    source: 'local' | 'bw' | 'op' = 'local'
  ): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('password-vault:fill-entry', { entryId, source }),

  passwordVaultFillGenerated: (opts?: {
    length?: number
    symbols?: boolean
  }): Promise<{ ok: boolean; copied?: boolean; error?: string }> =>
    ipcRenderer.invoke('password-vault:fill-generated', opts),

  passwordVaultImportCsv: (): Promise<{
    canceled: boolean
    summary?: {
      added: number
      updated: number
      duplicatesSkipped: number
      skippedInvalid: number
      format?: string
    }
    error?: string
  }> => ipcRenderer.invoke('password-vault:import-csv'),

  passwordVaultExportEncrypted: (
    passphrase: string
  ): Promise<{ canceled: boolean; count?: number; error?: string }> =>
    ipcRenderer.invoke('password-vault:export-encrypted', passphrase),

  passwordVaultImportEncrypted: (
    passphrase: string
  ): Promise<{
    canceled: boolean
    summary?: {
      added: number
      updated: number
      duplicatesSkipped: number
      skippedInvalid: number
      format?: string
    }
    error?: string
  }> => ipcRenderer.invoke('password-vault:import-encrypted', passphrase),

  contactProfileGet: (): Promise<{
    fullName: string
    email: string
    phone: string
    address: string
    city: string
    postalCode: string
    country: string
  } | null> => ipcRenderer.invoke('contact-profile:get'),

  contactProfileSave: (profile: {
    fullName: string
    email: string
    phone: string
    address: string
    city: string
    postalCode: string
    country: string
  }): Promise<{
    fullName: string
    email: string
    phone: string
    address: string
    city: string
    postalCode: string
    country: string
  } | null> => ipcRenderer.invoke('contact-profile:save', profile),

  contactProfileClear: (): Promise<{
    fullName: string
    email: string
    phone: string
    address: string
    city: string
    postalCode: string
    country: string
  } | null> => ipcRenderer.invoke('contact-profile:clear'),

  contactProfileFillActive: (): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('contact-profile:fill-active'),

  browserMigrationImportBookmarksHtml: (): Promise<{
    canceled: boolean
    foldersCreated?: number
    linksAdded?: number
    duplicatesSkipped?: number
    error?: string
  }> => ipcRenderer.invoke('browser-migration:import-bookmarks-html'),
  openWorkspaceSession: (workspace: { id: string; name: string; url?: string }) =>
    IPC_EVENTS_RENDERER.openWorkspaceSession.invoke(workspace),
  resetWorkspaceSession: (workspace: { id: string; name: string }) =>
    IPC_EVENTS_RENDERER.resetWorkspaceSession.invoke(workspace),
  workspaceExtensionsList: (workspace: { id: string; name: string }) =>
    ipcRenderer.invoke('workspace-extensions:list', workspace),
  workspaceExtensionsInstall: (workspace: { id: string; name: string }) =>
    ipcRenderer.invoke('workspace-extensions:install', workspace),
  workspaceExtensionsRemove: (workspace: { id: string; name: string }, extensionId: string) =>
    ipcRenderer.invoke('workspace-extensions:remove', { workspace, extensionId }),
  workspaceExtensionsOpenPage: (
    workspace: { id: string; name: string },
    extensionId: string,
    relPath: string
  ) =>
    ipcRenderer.invoke('workspace-extensions:open-page', {
      workspace,
      extensionId,
      path: relPath
    }),

  openIncognitoWindow: (url?: string) => IPC_EVENTS_RENDERER.openIncognitoWindow.invoke(url),

  resolveSiteIcon: (pageUrl: string) => IPC_EVENTS_RENDERER.resolveSiteIcon.invoke(pageUrl),

  capturePageScreenshot: (
    opts: Parameters<typeof IPC_EVENTS_RENDERER.capturePageScreenshot.invoke>[0]
  ) => IPC_EVENTS_RENDERER.capturePageScreenshot.invoke(opts),

  listWebHighlights: () => IPC_EVENTS_RENDERER.webHighlightsList.invoke(),

  deleteWebHighlight: (id: string) => IPC_EVENTS_RENDERER.webHighlightDelete.invoke(id),

  exportHighlightsMarkdown: (url: string) => IPC_EVENTS_RENDERER.webHighlightsExportMd.invoke(url),

  listReadingList: () => IPC_EVENTS_RENDERER.readingListList.invoke(),

  saveActivePageOffline: () => IPC_EVENTS_RENDERER.readingListSaveActive.invoke(),

  openReadingListOffline: (id: string) => IPC_EVENTS_RENDERER.readingListOpenOffline.invoke(id),

  searchReadingList: (query: string) =>
    ipcRenderer.invoke('reading-list:search', query) as Promise<
      {
        id: string
        url: string
        title: string
        site: string
        readMinutes: number
        savedAt: string
        read: boolean
        snippet: string
        matchedBody: boolean
      }[]
    >,

  clearSiteDataForOrigin: (origin: string) =>
    ipcRenderer.invoke('privacy:clear-site-origin', origin) as Promise<{
      ok: boolean
      origin: string
    }>,

  openNormalWindow: (url?: string) => ipcRenderer.invoke('window:open-normal', url),

  listMobileTabs: () =>
    ipcRenderer.invoke('mobile-tabs:list') as Promise<
      { id: string; url: string; title: string; sentAt: string }[]
    >,

  dismissMobileTab: (id: string) => ipcRenderer.invoke('mobile-tabs:dismiss', id),

  toggleReadingListRead: (id: string) => IPC_EVENTS_RENDERER.readingListToggleRead.invoke(id),

  deleteReadingListItem: (id: string) => IPC_EVENTS_RENDERER.readingListDelete.invoke(id),

  saveTabsToCollection: (folderName: string, tabs: { url: string; title: string }[]) =>
    IPC_EVENTS_RENDERER.saveTabsCollection.invoke({ folderName, tabs }),

  togglePictureInPicture: (
    payload?:
      | string
      | { viewId?: string; action?: 'toggle' | 'focus' | 'restore'; videoFocus?: boolean }
  ) => IPC_EVENTS_RENDERER.togglePipActive.invoke(payload),

  browserExtensionsList: () => ipcRenderer.invoke('browser-extensions:list'),
  browserExtensionsInstallWebStore: (urlOrId: string) =>
    ipcRenderer.invoke('browser-extensions:install-webstore', urlOrId),
  browserExtensionsInstallCrx: () => ipcRenderer.invoke('browser-extensions:install-crx'),
  browserExtensionsInstallUnpacked: () => ipcRenderer.invoke('browser-extensions:install-unpacked'),
  browserExtensionsSetEnabled: (extensionId: string, enabled: boolean) =>
    ipcRenderer.invoke('browser-extensions:set-enabled', { extensionId, enabled }),
  browserExtensionsSetPinned: (extensionId: string, pinned: boolean) =>
    ipcRenderer.invoke('browser-extensions:set-pinned', { extensionId, pinned }),
  browserExtensionsRemove: (extensionId: string) =>
    ipcRenderer.invoke('browser-extensions:remove', extensionId),
  browserExtensionsOpenAction: (extensionId: string, anchor?: { x: number; y: number }) =>
    ipcRenderer.invoke('browser-extensions:open-action', { extensionId, anchor }),
  browserExtensionsOpenOptions: (extensionId: string) =>
    ipcRenderer.invoke('browser-extensions:open-options', extensionId),

  checkForSurfUpdate: (force?: boolean) => IPC_EVENTS_RENDERER.checkSurfUpdate.invoke(force),

  downloadWindowsUpdate: (): Promise<{
    ok: boolean
    filePath?: string
    version?: string
    error?: string
  }> => ipcRenderer.invoke('update:download-windows'),

  copyPageAsMarkdown: (): Promise<{ ok: boolean; title: string; warning?: string }> =>
    ipcRenderer.invoke('clipper:copy-markdown'),

  webContentsViewAction: <T extends WebContentsViewActionType>(
    viewId: string,
    type: T,
    ...args: WebContentsViewActionPayloads[T] extends undefined
      ? []
      : [payload: WebContentsViewActionPayloads[T]]
  ) => {
    const action = { type, payload: args[0] } as WebContentsViewAction
    return IPC_EVENTS_RENDERER.webContentsViewAction.invoke({ viewId, action } as any) as Promise<
      WebContentsViewActionOutputs[T]
    >
  },

  ...eventHandlers
}

// Processor threads only run background text extraction; each one that handles an image
// loads its own OCR models, so 12 of them mostly cost memory. Workers stay at the default.
const { sffs, resources } = initBackend({ num_processor_threads: 4 })

IPC_EVENTS_RENDERER.setSurfBackendHealth.on((_, state) => {
  // @ts-ignore
  sffs.js__backend_set_surf_backend_health(state)
})

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('RENDERER_TYPE', RendererType.Main)
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
    contextBridge.exposeInMainWorld('preloadEvents', eventHandlers)
    contextBridge.exposeInMainWorld('backend', {
      sffs,
      resources
    })
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.RENDERER_TYPE = RendererType.Main
  // @ts-ignore (define in dts)
  window.electron = electronAPI
  // @ts-ignore (define in dts)
  window.api = api
  // @ts-ignore (define in dts)
  window.backend = { sffs, resources }
  // @ts-ignore (define in dts)
  window.preloadEvents = eventHandlers
}

export type API = typeof api
export type PreloadEventHandlers = typeof eventHandlers

// Local document drop handler
if (process.isMainFrame) {
  window.addEventListener(
    'dragover',
    (event) => {
      if (!event.isTrusted) return
      if (!event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
    },
    true
  )

  window.addEventListener(
    'drop',
    (event) => {
      if (!event.isTrusted) return

      const files = Array.from(event.dataTransfer?.files ?? [])
      const paths = files
        .filter((file) =>
          /\.(html?|pdf|md|markdown|txt|log|png|jpe?g|webp|svg|gif|json|xml|ya?ml|csv|tsv|epub|docx|odt|xlsx|ods)$/i.test(
            file.name
          )
        )
        .map((file) => documentWebUtils.getPathForFile(file))
        .filter(Boolean)
        .slice(0, 32)

      if (!paths.length) return

      event.preventDefault()
      event.stopImmediatePropagation()
      documentIPC.send('local-document:drop', paths)
    },
    true
  )
}
