import { pickLang } from '../shared/lang.mjs'

// Normalized preview coordinates are independent of display scaling and page zoom.
export function cropRegionToPixels(
  region: unknown,
  imageWidth: number,
  imageHeight: number
): { x: number; y: number; width: number; height: number } {
  if (!region || typeof region !== 'object') {
    throw new Error(pickLang('Geçersiz seçim.', 'Invalid selection.'))
  }
  const { x, y, width, height } = region as Record<string, number>
  if (
    ![x, y, width, height].every(Number.isFinite) ||
    x < 0 ||
    y < 0 ||
    width <= 0 ||
    height <= 0 ||
    x >= 1 ||
    y >= 1 ||
    x + width > 1.000001 ||
    y + height > 1.000001
  ) {
    throw new Error(pickLang('Geçersiz seçim.', 'Invalid selection.'))
  }
  if (
    !Number.isSafeInteger(imageWidth) ||
    !Number.isSafeInteger(imageHeight) ||
    imageWidth <= 0 ||
    imageHeight <= 0
  ) {
    throw new Error(pickLang('Geçersiz görüntü boyutu.', 'Invalid image dimensions.'))
  }
  const left = Math.floor(x * imageWidth)
  const top = Math.floor(y * imageHeight)
  const right = Math.min(imageWidth, Math.ceil((x + width) * imageWidth))
  const bottom = Math.min(imageHeight, Math.ceil((y + height) * imageHeight))
  return { x: left, y: top, width: right - left, height: bottom - top }
}

// Only bounded PNG data is accepted by the existing privileged screenshot IPC.
export function decodeScreenshotPng(input: unknown): Buffer {
  const prefix = 'data:image/png;base64,'
  if (typeof input !== 'string' || !input.startsWith(prefix) || input.length > 44 * 1024 * 1024) {
    throw new Error(pickLang('Geçersiz ekran görüntüsü.', 'Invalid screenshot.'))
  }
  const png = Buffer.from(input.slice(prefix.length), 'base64')
  if (
    png.length < 33 ||
    png.length > 32 * 1024 * 1024 ||
    !png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
    png.readUInt32BE(8) !== 13 ||
    png.toString('ascii', 12, 16) !== 'IHDR'
  ) {
    throw new Error(pickLang('Geçersiz PNG.', 'Invalid PNG.'))
  }
  const width = png.readUInt32BE(16)
  const height = png.readUInt32BE(20)
  if (!width || !height || width * height > 32_000_000) {
    throw new Error(pickLang('Görüntü çok büyük.', 'Image is too large.'))
  }
  return png
}
