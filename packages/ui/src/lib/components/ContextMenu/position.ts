export const CONTEXT_MENU_OVERLAY_PADDING = 12
export const CONTEXT_MENU_OVERLAY_MIN_WIDTH = 300
export const CONTEXT_MENU_OVERLAY_DEFAULT_HEIGHT = 600

export interface ContextMenuPositionInput {
  x: number
  y: number
  menuWidth: number
  menuHeight: number
  viewportWidth: number
  viewportHeight: number
  margin?: number
}

export interface ContextMenuOverlayBoundsInput {
  x: number
  y: number
  viewportWidth: number
  viewportHeight: number
  menuWidth?: number
  menuHeight?: number
}

export interface RectBounds {
  x: number
  y: number
  width: number
  height: number
}

const clamp = (value: number, min: number, max: number): number => {
  if (max < min) return min
  return Math.min(Math.max(value, min), max)
}

/**
 * Clamp a context menu's top-left corner inside the viewport, flipping left/up
 * when the menu would overflow the right or bottom edge.
 */
export function computeContextMenuPosition(input: ContextMenuPositionInput): {
  x: number
  y: number
} {
  const margin = input.margin ?? CONTEXT_MENU_OVERLAY_PADDING
  const maxX = Math.max(margin, input.viewportWidth - input.menuWidth - margin)
  const maxY = Math.max(margin, input.viewportHeight - input.menuHeight - margin)

  const rawX =
    input.x + input.menuWidth + margin > input.viewportWidth ? input.x - input.menuWidth : input.x
  const rawY =
    input.y + input.menuHeight + margin > input.viewportHeight
      ? input.y - input.menuHeight
      : input.y

  return {
    x: Math.round(clamp(rawX, margin, maxX)),
    y: Math.round(clamp(rawY, margin, maxY))
  }
}

/**
 * Compute Electron overlay WebContentsView bounds so the menu (which has
 * `margin: 12px` inside the overlay) paints at the desired viewport position
 * without getting clipped by any window edge.
 */
export function computeContextMenuOverlayBounds(input: ContextMenuOverlayBoundsInput): RectBounds {
  const pad = CONTEXT_MENU_OVERLAY_PADDING
  const vw = Math.max(1, Math.round(input.viewportWidth))
  const vh = Math.max(1, Math.round(input.viewportHeight))

  if (
    typeof input.menuWidth === 'number' &&
    input.menuWidth > 0 &&
    typeof input.menuHeight === 'number' &&
    input.menuHeight > 0
  ) {
    const pos = computeContextMenuPosition({
      x: input.x,
      y: input.y,
      menuWidth: input.menuWidth,
      menuHeight: input.menuHeight,
      viewportWidth: vw,
      viewportHeight: vh,
      margin: pad
    })

    const overlayX = Math.max(0, Math.round(pos.x - pad))
    const overlayY = Math.max(0, Math.round(pos.y - pad))
    const minWidth = Math.max(CONTEXT_MENU_OVERLAY_MIN_WIDTH, Math.ceil(input.menuWidth + pad * 2))
    const minHeight = Math.max(Math.ceil(input.menuHeight + pad * 2), 1)
    const availableWidth = Math.max(1, vw - overlayX)
    const availableHeight = Math.max(1, vh - overlayY)

    return {
      x: overlayX,
      y: overlayY,
      width: Math.min(minWidth, availableWidth),
      height: Math.min(Math.max(CONTEXT_MENU_OVERLAY_DEFAULT_HEIGHT, minHeight), availableHeight)
    }
  }

  const overlayX = Math.max(0, Math.min(Math.round(input.x - pad), Math.max(0, vw - 1)))
  const overlayY = Math.max(0, Math.min(Math.round(input.y - pad), Math.max(0, vh - 1)))

  return {
    x: overlayX,
    y: overlayY,
    width: Math.min(CONTEXT_MENU_OVERLAY_MIN_WIDTH, Math.max(1, vw - overlayX)),
    height: Math.min(CONTEXT_MENU_OVERLAY_DEFAULT_HEIGHT, Math.max(1, vh - overlayY))
  }
}

export function boundsEqual(a: RectBounds | null | undefined, b: RectBounds): boolean {
  if (!a) return false
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}
