/** Pure validation helpers for native drag-and-drop and resource IDs (no Electron imports). */

const SAFE_IMAGE_EXTENSIONS: Record<string, string> = {
  png: 'png',
  jpeg: 'jpg',
  jpg: 'jpg',
  gif: 'gif',
  webp: 'webp',
  avif: 'avif',
  bmp: 'bmp',
  'x-icon': 'ico',
  'vnd.microsoft.icon': 'ico'
}

/** Resource identifiers must be a single path segment with no traversal or control chars. */
export function isSafeResourceId(id: unknown): id is string {
  return (
    typeof id === 'string' &&
    id.length > 0 &&
    id.length <= 255 &&
    id !== '.' &&
    id !== '..' &&
    !/[\\/\u0000-\u001f\u007f:]/.test(id) &&
    !id.includes('..')
  )
}

/** Map a MIME image subtype to a safe filename extension; reject SVG and arbitrary strings. */
export function safeImageExtension(fileType: unknown): string | null {
  if (typeof fileType !== 'string') return null
  const lower = fileType.trim().toLowerCase()
  if (!lower.startsWith('image/')) return null
  const subtype = lower.slice('image/'.length).split(';')[0].trim()
  return SAFE_IMAGE_EXTENSIONS[subtype] ?? null
}
