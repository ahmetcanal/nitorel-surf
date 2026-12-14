import { clipboard, dialog, nativeImage, Notification, type WebContents } from 'electron'
import fs from 'node:fs/promises'
import { getMainWindow } from './mainWindow'

export type ScreenshotMode = 'visible' | 'full'
export type ScreenshotAction = 'save' | 'clipboard'

export interface ScreenshotResult {
  ok: boolean
  mode: ScreenshotMode
  action: ScreenshotAction
  filePath?: string
  error?: string
}

const MAX_FULL_PAGE_HEIGHT = 16384

async function capturePngBuffer(contents: WebContents, mode: ScreenshotMode): Promise<Buffer> {
  if (mode === 'visible') {
    const img = await contents.capturePage()
    return img.toPNG()
  }

  let attachedHere = false
  try {
    if (!contents.debugger.isAttached()) {
      contents.debugger.attach('1.3')
      attachedHere = true
    }
    const metrics = (await contents.debugger.sendCommand('Page.getLayoutMetrics')) as {
      cssContentSize?: { width?: number; height?: number }
      contentSize?: { width?: number; height?: number }
    }
    const size = metrics.cssContentSize ?? metrics.contentSize
    const width = Math.max(320, Math.min(4096, Math.ceil(size?.width ?? 1280)))
    const height = Math.max(200, Math.min(MAX_FULL_PAGE_HEIGHT, Math.ceil(size?.height ?? 900)))

    const shot = (await contents.debugger.sendCommand('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      captureBeyondViewport: true,
      clip: { x: 0, y: 0, width, height, scale: 1 }
    })) as { data?: string }

    if (shot?.data) {
      return Buffer.from(shot.data, 'base64')
    }
  } catch {
    // Graceful fallback to visible viewport capture if DevTools debugger is unavailable.
  } finally {
    if (attachedHere && !contents.isDestroyed() && contents.debugger.isAttached()) {
      try {
        contents.debugger.detach()
      } catch {
        // ignore
      }
    }
  }

  const fallback = await contents.capturePage()
  return fallback.toPNG()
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
