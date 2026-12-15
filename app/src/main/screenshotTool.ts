import { clipboard, dialog, nativeImage, Notification, type WebContents } from 'electron'
import fs from 'node:fs/promises'
import { getMainWindow } from './mainWindow'
import { captureFullPagePng, restorePageAfterCapture } from './fullPageCapture'

export type ScreenshotMode = 'visible' | 'full'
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
        'Tüm sayfa yakalaması zaman aşımına uğradı.'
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
    'Ekran görüntüsü zaman aşımına uğradı.'
  )
  return img.toPNG()
}

function buildDefaultFilename(mode: ScreenshotMode): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  return `nitorel-surf-${mode === 'full' ? 'tum-sayfa' : 'gorunur-alan'}-${stamp}.png`
}

export async function captureScreenshotFromWebContents(
  contents: WebContents,
  opts: { mode: ScreenshotMode; action: ScreenshotAction }
): Promise<ScreenshotResult> {
  if (!contents || contents.isDestroyed()) {
    return { ok: false, mode: opts.mode, action: opts.action, error: 'Aktif sayfa bulunamadı.' }
  }

  try {
    const png = await capturePngBuffer(contents, opts.mode)
    if (opts.action === 'clipboard') {
      clipboard.writeImage(nativeImage.createFromBuffer(png))
      new Notification({
        title: 'Nitorel Surf Ekran Görüntüsü',
        body:
          opts.mode === 'full'
            ? 'Tüm sayfa ekran görüntüsü panoya kopyalandı.'
            : 'Görünür alan ekran görüntüsü panoya kopyalandı.',
        silent: true
      }).show()
      return { ok: true, mode: opts.mode, action: opts.action }
    }

    const win = getMainWindow()
    const picked = await dialog.showSaveDialog(win ?? undefined, {
      title: 'Ekran Görüntüsünü Kaydet',
      defaultPath: buildDefaultFilename(opts.mode),
      filters: [{ name: 'PNG Görseli', extensions: ['png'] }]
    })
    if (picked.canceled || !picked.filePath) {
      return { ok: false, mode: opts.mode, action: opts.action, error: 'cancelled' }
    }
    await fs.writeFile(picked.filePath, png)
    new Notification({
      title: 'Nitorel Surf Ekran Görüntüsü',
      body: 'Ekran görüntüsü PNG olarak kaydedildi.',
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
