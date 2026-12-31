import { session, ipcMain, app, shell, dialog, Notification, nativeImage } from 'electron'
import { getMainWindow } from './mainWindow'
import { randomUUID } from 'crypto'
import fs, { promises as fsp } from 'fs'
import path from 'path'
import mime from 'mime-types'
import { IPC_EVENTS_MAIN } from '@deta/services/ipc'
import type { DownloadPathResponseMessage } from '@deta/types'
import { isPathSafe, PDFViewerEntryPoint } from './utils'
import { resolveContainedFile } from './pathPolicy'
import { isTopFrame, isCoreDocument, isExpectedDocument } from './ipcSenderPolicy'
import {
  createDownloadCompletionController,
  isSafeDownloadName,
  isResourceDownloadDestination,
  moveFileAcrossDevices
} from './downloadPolicy'
import { htmlToMarkdown, useLogScope } from '@deta/utils'
import { pickLang } from '@deta/utils/i18n'
import { useSFFSMain } from './sffs'
import { interceptFlaggedDownload } from './phishingProtection'
import { getUserConfig, updateUserConfigSettings } from './config'

const log = useLogScope('Download Manager')

export interface TrackedDownloadItem {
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

const MAX_TRACKED_DOWNLOADS = 100
const trackedDownloads: TrackedDownloadItem[] = []
const activeDownloadHandles = new Map<string, Electron.DownloadItem>()

function upsertTrackedDownload(item: TrackedDownloadItem) {
  const idx = trackedDownloads.findIndex((d) => d.id === item.id)
  if (idx >= 0) {
    trackedDownloads[idx] = { ...trackedDownloads[idx], ...item }
  } else {
    trackedDownloads.unshift(item)
    if (trackedDownloads.length > MAX_TRACKED_DOWNLOADS) {
      trackedDownloads.length = MAX_TRACKED_DOWNLOADS
    }
  }
}

export function listTrackedDownloads(): TrackedDownloadItem[] {
  return trackedDownloads.map((item) => ({ ...item }))
}

export function cancelTrackedDownload(id: string): boolean {
  const handle = activeDownloadHandles.get(id)
  if (!handle) return false
  try {
    handle.cancel()
    return true
  } catch {
    return false
  }
}

export function pauseTrackedDownload(id: string): boolean {
  const handle = activeDownloadHandles.get(id)
  if (!handle) return false
  try {
    if (!handle.isPaused()) handle.pause()
    const item = trackedDownloads.find((d) => d.id === id)
    if (item) {
      item.isPaused = true
      item.canResume = handle.canResume()
    }
    return true
  } catch {
    return false
  }
}

export function resumeTrackedDownload(id: string): boolean {
  const handle = activeDownloadHandles.get(id)
  if (!handle) return false
  try {
    if (handle.canResume()) {
      handle.resume()
      const item = trackedDownloads.find((d) => d.id === id)
      if (item) {
        item.isPaused = false
        item.canResume = false
      }
      return true
    }
    return false
  } catch {
    return false
  }
}

export function retryTrackedDownload(id: string): boolean {
  const item = trackedDownloads.find((d) => d.id === id)
  if (!item?.url || !/^https?:\/\//i.test(item.url)) return false
  try {
    session.fromPartition('persist:horizon').downloadURL(item.url)
    return true
  } catch {
    return false
  }
}

export function startTrackedDownloadDrag(sender: Electron.WebContents, id: string): boolean {
  const item = trackedDownloads.find((d) => d.id === id)
  if (!item?.savePath || item.state !== 'completed' || !fs.existsSync(item.savePath)) return false
  try {
    const icon = nativeImage.createFromDataURL(
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAQAAAC1+jfqAAAAIElEQVR42mNgGAWjYBSMglEwCkbBKKA8AAAD//wMABQAAAXr8v6YAAAAASUVORK5CYII='
    )
    sender.startDrag({ file: item.savePath, icon })
    return true
  } catch {
    return false
  }
}

export function showTrackedDownloadInFolder(id: string): boolean {
  const item = trackedDownloads.find((d) => d.id === id)
  if (!item?.savePath || !fs.existsSync(item.savePath)) return false
  shell.showItemInFolder(item.savePath)
  return true
}

export async function openTrackedDownload(id: string): Promise<boolean> {
  const item = trackedDownloads.find((d) => d.id === id)
  if (!item?.savePath || !fs.existsSync(item.savePath)) return false
  const err = await shell.openPath(item.savePath)
  return err === ''
}

export function clearFinishedDownloads(): TrackedDownloadItem[] {
  for (let i = trackedDownloads.length - 1; i >= 0; i--) {
    if (trackedDownloads[i].state !== 'progressing') {
      trackedDownloads.splice(i, 1)
    }
  }
  return listTrackedDownloads()
}

/** Removes a partial download. A missing file is fine; any other failure is logged. */
const removeTempDownload = async (filePath: string) => {
  try {
    await fsp.unlink(filePath)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    log.error('Could not remove temporary download:', filePath, error)
  }
}

export function initDownloadManager(partition: string) {
  const targetSession = session.fromPartition(partition)

  targetSession.on('will-download', (_event, downloadItem, sourceWebContents) => {
    if (interceptFlaggedDownload(downloadItem, sourceWebContents)) return
    let finalPath = ''
    let downloadFilePath = ''
    let copyToUserDownloadsDirectory = false

    const downloadId = randomUUID()
    const filename = downloadItem.getFilename()
    if (!isSafeDownloadName(filename)) {
      downloadItem.cancel()
      return
    }
    const tempDownloadPath = path.join(app.getPath('temp'), `${downloadId}-${filename}`)

    const fileExtension = path.extname(filename).toLowerCase()
    const mimeType = mime.lookup(fileExtension) || downloadItem.getMimeType()
    const url = downloadItem.getURL()

    activeDownloadHandles.set(downloadId, downloadItem)
    upsertTrackedDownload({
      id: downloadId,
      filename,
      url,
      mimeType,
      savePath: '',
      receivedBytes: 0,
      totalBytes: downloadItem.getTotalBytes(),
      state: 'progressing',
      startTime: Date.now()
    })

    log.debug('will-download', mimeType)

    const sourcePageUrl = sourceWebContents ? sourceWebContents.getURL() : null

    const sourceIsPDFViewer =
      (sourcePageUrl &&
        isExpectedDocument(sourcePageUrl, PDFViewerEntryPoint) &&
        url.startsWith('blob:')) ||
      false

    log.debug('source is PDF viewer:', sourceIsPDFViewer)

    const downloadsPath = app.getPath('downloads')
    const downloadedFilePath = path.join(downloadsPath, filename)

    let defaultPath: string | undefined = undefined
    if (isPathSafe(downloadsPath, downloadedFilePath)) {
      defaultPath = downloadedFilePath
    }

    const mainWindow = getMainWindow()
    const webContents = mainWindow?.webContents
    if (!webContents) {
      log.error('No main window found')
      downloadItem.cancel()
      return
    }

    if (sourceIsPDFViewer) {
      log.debug('source is PDF viewer, skipping resource creation')

      downloadItem.setSaveDialogOptions({
        title: pickLang('PDF’i Kaydet', 'Save PDF'),
        defaultPath: defaultPath
      })

      return
    } else {
      downloadItem.pause()
      downloadItem.setSavePath(tempDownloadPath)
    }

    const moveTempFile = async (destination: string): Promise<boolean> => {
      try {
        // A native Save dialog is the only source of an external destination.
        if (copyToUserDownloadsDirectory && downloadFilePath) {
          await fsp.copyFile(tempDownloadPath, downloadFilePath)
          if (path.resolve(destination) === path.resolve(downloadFilePath)) {
            await fsp.unlink(tempDownloadPath)
            return true
          }
        }
        // The renderer-provided resource path was checked at response time;
        // check it again immediately before promoting the finished download.
        if (
          !(await isResourceDownloadDestination(
            path.join(app.getPath('userData'), 'sffs_backend', 'resources'),
            destination
          ))
        )
          return false
        await moveFileAcrossDevices(tempDownloadPath, destination)
        return true
      } catch (error) {
        log.error('Could not promote completed download:', error)
        return false
      }
    }

    const responseChannel = `download-path-response-${downloadId}`
    const handleDownloadComplete = async (state: 'interrupted' | 'completed' | 'cancelled') => {
      let savePath = ''
      if (state === 'completed') {
        if (finalPath && (await moveTempFile(finalPath))) {
          savePath = finalPath
        } else {
          state = 'interrupted'
          await removeTempDownload(tempDownloadPath)
        }
      } else {
        await removeTempDownload(tempDownloadPath)
      }
      activeDownloadHandles.delete(downloadId)
      const resolvedSavePath =
        downloadFilePath && fs.existsSync(downloadFilePath) ? downloadFilePath : savePath
      upsertTrackedDownload({
        id: downloadId,
        filename: downloadItem.getFilename(),
        url,
        mimeType,
        savePath: resolvedSavePath,
        receivedBytes: downloadItem.getReceivedBytes(),
        totalBytes: downloadItem.getTotalBytes(),
        state,
        isPaused: false,
        canResume: false,
        startTime: downloadItem.getStartTime() * 1000 || Date.now(),
        endTime: Date.now()
      })
      if (state === 'completed' && resolvedSavePath) {
        try {
          const note = new Notification({
            title: pickLang('İndirme tamamlandı', 'Download completed'),
            body: pickLang(
              `${downloadItem.getFilename()} — açmak için tıklayın`,
              `${downloadItem.getFilename()} — click to open`
            ),
            silent: true
          })
          note.on('click', () => {
            void shell.openPath(resolvedSavePath).then((err) => {
              if (err) shell.showItemInFolder(resolvedSavePath)
            })
          })
          note.show()
        } catch {
          // Notification unsupported on headless/minimal environments.
        }
      }
      if (webContents.isDestroyed()) return

      IPC_EVENTS_MAIN.downloadDone.sendToWebContents(webContents, {
        id: downloadId,
        state: state,
        filename: downloadItem.getFilename(),
        mimeType: mimeType,
        totalBytes: downloadItem.getTotalBytes(),
        contentDisposition: downloadItem.getContentDisposition(),
        startTime: downloadItem.getStartTime(),
        endTime: Date.now(),
        urlChain: downloadItem.getURLChain(),
        lastModifiedTime: downloadItem.getLastModifiedTime(),
        eTag: downloadItem.getETag(),
        savePath: savePath
      })
    }

    const cleanupListeners = () => {
      ipcMain.removeListener(responseChannel, onDownloadPath)
      if (!webContents.isDestroyed()) {
        webContents.removeListener('destroyed', onWebContentsDestroyed)
      }
    }

    const controller = createDownloadCompletionController({
      resume: () => downloadItem.resume(),
      cancel: () => downloadItem.cancel(),
      cleanupListener: cleanupListeners,
      finalize: handleDownloadComplete
    })

    const onWebContentsDestroyed = () => {
      ipcMain.removeListener(responseChannel, onDownloadPath)
      void controller.onDestinationRejected()
    }

    const onDownloadPath = async (
      event: Electron.IpcMainEvent,
      data: DownloadPathResponseMessage
    ) => {
      // Ignore unrelated renderers without consuming the legitimate response.
      if (
        webContents.isDestroyed() ||
        event.sender.id !== webContents.id ||
        !isTopFrame(event.senderFrame, webContents.mainFrame) ||
        !event.senderFrame ||
        !isCoreDocument(event.senderFrame.url)
      )
        return
      ipcMain.removeListener(responseChannel, onDownloadPath)

      try {
        if (
          !data ||
          typeof data.copyToDownloads !== 'boolean' ||
          (data.path != null && typeof data.path !== 'string')
        ) {
          await controller.onDestinationRejected()
          return
        }
        const { path: resourcePath, copyToDownloads } = data
        if (
          resourcePath &&
          !(await isResourceDownloadDestination(
            path.join(app.getPath('userData'), 'sffs_backend', 'resources'),
            resourcePath
          ))
        ) {
          await controller.onDestinationRejected()
          return
        }
        if (!resourcePath && !copyToDownloads) {
          await controller.onDestinationRejected()
          return
        }

        log.debug('download destination received')

        copyToUserDownloadsDirectory = copyToDownloads

        if (copyToUserDownloadsDirectory) {
          if (mainWindow.isDestroyed()) {
            await controller.onDestinationRejected()
            return
          }
          const { filePath, canceled } = await dialog.showSaveDialog(mainWindow, {
            title: pickLang('Dosyayı Kaydet', 'Save File'),
            defaultPath: defaultPath
          })

          if (canceled || !filePath) {
            log.debug('User canceled save dialog')
            await controller.onDestinationRejected()
            return
          }

          downloadFilePath = filePath
        }

        if (resourcePath) {
          finalPath = resourcePath
        } else if (downloadFilePath) {
          finalPath = downloadFilePath
        }

        await controller.onDestinationResolved()
      } catch (error) {
        log.error('Error handling download destination:', error)
        await controller.onDestinationRejected()
      }
    }
    ipcMain.on(responseChannel, onDownloadPath)
    webContents.once('destroyed', onWebContentsDestroyed)

    IPC_EVENTS_MAIN.downloadRequest.sendToWebContents(webContents, {
      id: downloadId,
      url: url,
      filename: filename,
      mimeType: mimeType,
      totalBytes: downloadItem.getTotalBytes(),
      contentDisposition: downloadItem.getContentDisposition(),
      startTime: downloadItem.getStartTime(),
      hasUserGesture: downloadItem.hasUserGesture(),
      sourceIsPDFViewer: sourceIsPDFViewer
    })

    downloadItem.on('updated', (_event, state) => {
      upsertTrackedDownload({
        id: downloadId,
        filename: downloadItem.getFilename(),
        url,
        mimeType,
        savePath: downloadFilePath || finalPath,
        receivedBytes: downloadItem.getReceivedBytes(),
        totalBytes: downloadItem.getTotalBytes(),
        state: state === 'interrupted' ? 'interrupted' : 'progressing',
        isPaused: downloadItem.isPaused(),
        canResume: downloadItem.canResume(),
        startTime: downloadItem.getStartTime() * 1000 || Date.now()
      })
      if (webContents.isDestroyed()) return
      log.debug(
        'download-updated',
        state,
        downloadItem.getReceivedBytes(),
        downloadItem.getTotalBytes()
      )

      IPC_EVENTS_MAIN.downloadUpdated.sendToWebContents(webContents, {
        id: downloadId,
        state: state,
        receivedBytes: downloadItem.getReceivedBytes(),
        totalBytes: downloadItem.getTotalBytes(),
        isPaused: downloadItem.isPaused(),
        canResume: downloadItem.canResume()
      })
    })

    downloadItem.once('done', async (_event, state) => {
      log.debug('download-done', state, downloadItem.getFilename())

      await controller.onDownloadDone(state)
    })
  })
}

/**
 * Opens the file associtated with a resource in the resources folder using the system file explorer.
 */
export const openResourceAsFile = async (resourceId: string, basePath: string) => {
  try {
    const sffs = useSFFSMain()
    if (!sffs) {
      log.error('SFFS is not initialized')
      return
    }

    const resource = await sffs.readResource(resourceId)
    if (!resource) {
      log.error('Resource not found:', resourceId)
      return
    }

    const resourcePath = await resolveContainedFile(basePath, resource.path)
    if (!resourcePath) {
      log.error('Resource path is not safe or not found:', basePath, resource.path)
      return
    }

    // show popop informing user about not editing the file directly
    const mainWindow = getMainWindow()
    if (!mainWindow) {
      log.error('No main window found')
      return
    }

    const config = getUserConfig()
    if (!config.settings.acknowledged_editing_resource_files) {
      const { response } = await dialog.showMessageBox(mainWindow, {
        type: 'info',
        buttons: [pickLang('Anladım', 'Got it'), pickLang('İptal', 'Cancel')],
        defaultId: 0,
        cancelId: 1,
        title: pickLang('Kaynak Konumunu Aç', 'Open Resource Location'),
        message: pickLang(
          'Dikkat: Sorun yaşamamak için kaynak dosyalarını Nitorel Surf dışında yeniden adlandırma veya taşıma.',
          'Note: To avoid issues, do not rename or move resource files outside Nitorel Surf.'
        )
      })

      if (response !== 0) {
        log.debug('User canceled opening resource location')
        return
      }

      updateUserConfigSettings({
        acknowledged_editing_resource_files: true
      })
    }

    log.debug('Opening resource file at', resourcePath)
    shell.showItemInFolder(resourcePath)
  } catch (err) {
    log.error('Error opening resource as file:', err)
    return
  }
}

/**
 * Exports the file associated with a resource to a user-selected location.
 */
export const exportResource = async (resourceId: string, basePath: string) => {
  try {
    const sffs = useSFFSMain()
    if (!sffs) {
      log.error('SFFS is not initialized')
      return
    }

    const resource = await sffs.readResource(resourceId)
    if (!resource) {
      log.error('Resource not found:', resourceId)
      return
    }

    const resourcePath = await resolveContainedFile(basePath, resource.path)
    if (!resourcePath) {
      log.error('Resource path is not safe or not found:', basePath, resource.path)
      return
    }

    const mainWindow = getMainWindow()
    if (!mainWindow) {
      log.error('No main window found')
      return
    }

    const fileName = path.basename(resourcePath)

    // prompt user to select save location
    const { filePath, canceled } = await dialog.showSaveDialog(mainWindow, {
      title: pickLang('Kaynağı Dışa Aktar', 'Export Resource'),
      defaultPath: fileName
    })

    if (canceled || !filePath) {
      log.debug('User canceled export dialog')
      return
    }

    // read the resource file and convert to markdown
    const buffer = await fs.promises.readFile(resourcePath)
    let text = buffer.toString('utf-8')
    const markdown = await htmlToMarkdown(text, true)

    // write the markdown to the selected location
    await fs.promises.writeFile(filePath, markdown, 'utf-8')

    log.debug('Opening resource file at', filePath)
    shell.showItemInFolder(filePath)
  } catch (err) {
    log.error('Error exporting resource:', err)
    return
  }
}
