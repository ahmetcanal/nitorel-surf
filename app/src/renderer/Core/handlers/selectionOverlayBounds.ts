export type RectBox = { x: number; y: number; width: number; height: number }
export type SelectionRect = {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

export const TOOLBAR_SIZE = { width: 320, height: 58 }
export const PREVIEW_SIZE = { width: 416, height: 392 }

/**
 * Pure bounds calculator for the privileged selection overlay.
 * Positions the compact toolbar or Marks preview near the text selection,
 * always clamped inside the active web view bounds.
 */
export function computeSelectionOverlayBounds(
  mode: 'toolbar' | 'preview',
  selectionRect: SelectionRect,
  viewBounds: RectBox
): RectBox {
  const size = mode === 'preview' ? PREVIEW_SIZE : TOOLBAR_SIZE
  const pad = 10
  const width = Math.min(size.width, Math.max(240, viewBounds.width - pad * 2))
  const height = Math.min(size.height, Math.max(48, viewBounds.height - pad * 2))

  const centerX = viewBounds.x + selectionRect.left + selectionRect.width / 2
  let x = Math.round(centerX - width / 2)
  const minX = viewBounds.x + pad
  const maxX = Math.max(minX, viewBounds.x + viewBounds.width - width - pad)
  x = Math.min(Math.max(x, minX), maxX)

  const gap = 8
  const belowY = Math.round(viewBounds.y + selectionRect.bottom + gap)
  const aboveY = Math.round(viewBounds.y + selectionRect.top - height - gap)
  const minY = viewBounds.y + pad
  const maxY = Math.max(minY, viewBounds.y + viewBounds.height - height - pad)

  let y: number
  if (mode === 'toolbar') {
    y = aboveY >= minY ? aboveY : Math.min(belowY, maxY)
  } else {
    const rightX = Math.round(viewBounds.x + selectionRect.right + 14)
    if (rightX + width + pad <= viewBounds.x + viewBounds.width) {
      x = rightX
      y = Math.min(Math.max(Math.round(viewBounds.y + selectionRect.top - 24), minY), maxY)
    } else {
      y = belowY <= maxY ? belowY : Math.max(aboveY, minY)
    }
  }

  return { x, y, width, height }
}
