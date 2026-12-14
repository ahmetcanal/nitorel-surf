import { session, ipcMain, app, shell, dialog } from 'electron'
import { getMainWindow } from './mainWindow'
import { randomUUID } from 'crypto'
import fs, { promises as fsp } from 'fs'
import path from 'path'
import mime from 'mime-types'
import { IPC_EVENTS_MAIN } from '@deta/services/ipc'
import type { DownloadPathResponseMessage, SFFSResource } from '@deta/types'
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
import { useSFFSMain } from './sffs'
import { getUserConfig, updateUserConfigSettings } from './config'

const log = useLogScope('Download Manager')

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

    log.debug('will-download', mimeType)

    const sourcePageUrl = sourceWebContents ? sourceWebContents.getURL() : null

    const sourceIsPDFViewer =
      (sourcePageUrl && isExpectedDocument(sourcePageUrl, PDFViewerEntryPoint) && url.startsWith('blob:')) ||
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
        title: 'PDF’i Kaydet',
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
        if (!(await isResourceDownloadDestination(
          path.join(app.getPath('userData'), 'sffs_backend', 'resources'), destination
        ))) return false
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
        if (finalPath && await moveTempFile(finalPath)) {
          savePath = finalPath
        } else {
          state = 'interrupted'
          await removeTempDownload(tempDownloadPath)
        }
      } else {
        await removeTempDownload(tempDownloadPath)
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

    const onDownloadPath = async (event: Electron.IpcMainEvent, data: DownloadPathResponseMessage) => {
      // Ignore unrelated renderers without consuming the legitimate response.
      if (webContents.isDestroyed() || event.sender.id !== webContents.id ||
          !isTopFrame(event.senderFrame, webContents.mainFrame) ||
          !event.senderFrame || !isCoreDocument(event.senderFrame.url)) return
      ipcMain.removeListener(responseChannel, onDownloadPath)

      try {
        if (!data || typeof data.copyToDownloads !== 'boolean' ||
            (data.path != null && typeof data.path !== 'string')) {
          await controller.onDestinationRejected()
          return
        }
        const { path: resourcePath, copyToDownloads } = data
        if (resourcePath && !(await isResourceDownloadDestination(
          path.join(app.getPath('userData'), 'sffs_backend', 'resources'), resourcePath
        ))) {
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
            title: 'Dosyayı Kaydet',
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
        buttons: ['Anladım', 'İptal'],
        defaultId: 0,
        cancelId: 1,
        title: 'Kaynak Konumunu Aç',
        message:
          'Dikkat: Sorun yaşamamak için kaynak dosyalarını Nitorel Surf dışında yeniden adlandırma veya taşıma.'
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
      title: 'Kaynağı Dışa Aktar',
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
