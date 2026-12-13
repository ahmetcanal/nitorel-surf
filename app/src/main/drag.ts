import { appIcon } from './appIcon'
import { app, nativeImage } from 'electron'
import fs from 'fs/promises'
import path from 'path'
import { useLogScope } from '@deta/utils'
import { isPathSafe, resolveContainedFile } from './pathPolicy'
import { isSafeResourceId, safeImageExtension } from './dragPolicy'

const log = useLogScope('drag')

const getPreviewImage = (filePath: string, fileType: string) => {
  if (fileType.startsWith('image')) {
    const previewImage = nativeImage.createFromPath(filePath)
    if (!previewImage.isEmpty()) {
      const size = previewImage.getSize()
      return previewImage.resize({ width: 100, height: (100 * size.height) / size.width })
    }
  }

  // get our own app icon
  const iconPath = appIcon

  const image = nativeImage.createFromPath(iconPath)
  return image.resize({ width: 50, height: 50 })
}

export const handleDragStart = async (
  webContents: Electron.WebContents,
  resourceId: string,
  filePath: string,
  fileType: string,
  resourcesBasePath: string = path.join(app.getPath('userData'), 'sffs_backend', 'resources')
) => {
  try {
    if (
      !isSafeResourceId(resourceId) ||
      typeof filePath !== 'string' ||
      typeof fileType !== 'string'
    ) {
      log.warn('Rejected invalid drag start parameters')
      return
    }

    const safeFilePath = await resolveContainedFile(resourcesBasePath, filePath)
    if (!safeFilePath) {
      log.warn('Rejected drag start outside resources directory')
      return
    }

    log.log('Start drag', safeFilePath)

    const previewImage = getPreviewImage(safeFilePath, fileType)
    const imageType = safeImageExtension(fileType)

    if (imageType) {
      // Create a copy with a validated extension so target apps recognize the image type.
      const tempDir = app.getPath('temp')
      const tempFilePath = path.join(tempDir, `space_resource_${resourceId}.${imageType}`)
      if (!isPathSafe(tempDir, tempFilePath)) {
        log.warn('Rejected unsafe temp drag path')
        return
      }

      log.log('Temp file path', tempFilePath)

      await fs.copyFile(safeFilePath, tempFilePath)

      webContents.startDrag({
        file: tempFilePath,
        icon: previewImage
      })
    } else {
      webContents.startDrag({
        file: safeFilePath,
        icon: previewImage
      })
    }
  } catch (error) {
    log.error('Error starting drag', error)
  }
}
