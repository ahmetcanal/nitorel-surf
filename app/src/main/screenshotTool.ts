import { dialog, nativeImage, Notification, type WebContents } from 'electron'
import { pickLang } from '@deta/utils/i18n'
import { writeClipboardPng } from './clipboard'
import fs from 'node:fs/promises'
import { getMainWindow } from './mainWindow'
import { captureFullPagePng, restorePageAfterCapture } from './fullPageCapture'

import { cropRegionToPixels, decodeScreenshotPng } from './regionScreenshotPolicy'

export type ScreenshotMode = 'visible' | 'full' | 'region'
export type ScreenshotAction = 'save' | 'clipboard'

export interface ScreenshotResult {
  ok: boolean
  mode: ScreenshotMode
  action: ScreenshotAction
  filePath?: string
  error?: string
}

const CAPTURE_TIMEOUT_MS = 20_000
const SHOW_SETTLE_MS = 120

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms)
    })
  ]).finally(() => clearTimeout(timer))
}

async function capturePngBuffer(contents: WebContents, mode: ScreenshotMode): Promise<Buffer> {
  // The view was just re-attached; give the compositor a frame before capturing.
  await new Promise((resolve) => setTimeout(resolve, SHOW_SETTLE_MS))
  if (mode === 'full') {
    try {
      return await withTimeout(
        captureFullPagePng(contents),
        CAPTURE_TIMEOUT_MS,
        pickLang('Tüm sayfa yakalaması zaman aşımına uğradı.', 'Full-page capture timed out.')
      )
    } catch (error) {
      console.warn('[screenshot] full-page capture failed, using visible area', error)
      // A timed-out capture can leave the debugger attached; free it for the next try.
      if (!contents.isDestroyed() && contents.debugger.isAttached()) {
        try {
          contents.debugger.detach()
        } catch {
          // ignore
        }
      }
      // Detaching ends the CDP session, which drops the viewport override; the
      // page's own styles still need restoring.
      await restorePageAfterCapture(contents)
    }
  }
  const img = await withTimeout(
    contents.capturePage(),
    CAPTURE_TIMEOUT_MS,
    pickLang('Ekran görüntüsü zaman aşımına uğradı.', 'Screenshot capture timed out.')
  )
  return img.toPNG()
}

function buildDefaultFilename(mode: ScreenshotMode): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  return `nitorel-surf-${mode === 'region' ? 'bolge' : mode === 'full' ? 'tum-sayfa' : 'gorunur-alan'}-${stamp}.png`
}

export async function captureScreenshotFromWebContents(
  contents: WebContents,
  opts: {
    mode: ScreenshotMode
    action: ScreenshotAction
    region?: { x: number; y: number; width: number; height: number }
    previewPng?: string
  }
): Promise<ScreenshotResult> {
  if (!contents || contents.isDestroyed()) {
    return {
      ok: false,
      mode: opts.mode,
      action: opts.action,
      error: pickLang('Aktif sayfa bulunamadı.', 'No active page found.')
    }
  }

  try {
    let png: Buffer
    if (opts.mode === 'region') {
      // Crop the exact preview that the user selected, not a later page state.
      const snapshot = decodeScreenshotPng(opts.previewPng)
      const image = nativeImage.createFromBuffer(snapshot)
      if (image.isEmpty()) {
        throw new Error(pickLang('Ekran görüntüsü okunamadı.', 'Could not read screenshot.'))
      }
      const size = image.getSize()
      const rect = cropRegionToPixels(opts.region, size.width, size.height)
      const cropped = image.crop(rect)
      if (cropped.isEmpty()) {
        throw new Error(pickLang('Seçilen alan boş.', 'Selected area is empty.'))
      }
      png = cropped.toPNG()
    } else {
      png = await capturePngBuffer(contents, opts.mode)
    }
    if (opts.action === 'clipboard') {
      await writeClipboardPng(png)
      new Notification({
        title: pickLang('Nitorel Surf Ekran Görüntüsü', 'Nitorel Surf Screenshot'),
        body:
          opts.mode === 'region'
            ? pickLang('Seçilen alan panoya kopyalandı.', 'Selected area copied to clipboard.')
            : opts.mode === 'full'
              ? pickLang(
                  'Tüm sayfa ekran görüntüsü panoya kopyalandı.',
                  'Full-page screenshot copied to clipboard.'
                )
              : pickLang(
                  'Görünür alan ekran görüntüsü panoya kopyalandı.',
                  'Visible area screenshot copied to clipboard.'
                ),
        silent: true
      }).show()
      return { ok: true, mode: opts.mode, action: opts.action }
    }

    const win = getMainWindow()
    const options = {
      title: pickLang('Ekran Görüntüsünü Kaydet', 'Save Screenshot'),
      defaultPath: buildDefaultFilename(opts.mode),
      filters: [{ name: pickLang('PNG Görseli', 'PNG Image'), extensions: ['png'] }]
    }
    const picked = win
      ? await dialog.showSaveDialog(win, options)
      : await dialog.showSaveDialog(options)
    if (picked.canceled || !picked.filePath) {
      return { ok: false, mode: opts.mode, action: opts.action, error: 'cancelled' }
    }
    await fs.writeFile(picked.filePath, png)
    new Notification({
      title: pickLang('Nitorel Surf Ekran Görüntüsü', 'Nitorel Surf Screenshot'),
      body: pickLang('Ekran görüntüsü PNG olarak kaydedildi.', 'Screenshot saved as PNG.'),
      silent: true
    }).show()
    return { ok: true, mode: opts.mode, action: opts.action, filePath: picked.filePath }
  } catch (error) {
    return {
      ok: false,
      mode: opts.mode,
      action: opts.action,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}
