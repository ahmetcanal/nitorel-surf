import type { SplitDropSlot, SplitLayoutPreset } from './splitViewModel'

export type SplitDropSide = 'left' | 'right'

export type SplitDragPayload = {
  tabId?: string
  url?: string
  title?: string
}

export type SplitDropEligibilityInput = {
  draggedTabId: string | null
  draggedUrl: string | null
  activeTabId: string | null
  splitTabIds: readonly string[]
  maxSecondaryPanes?: number
}

export type SplitOverlayBounds = {
  x: number
  y: number
  width: number
  height: number
}

export function canAcceptSplitDrop(input: SplitDropEligibilityInput): boolean {
  const maxSecondary = input.maxSecondaryPanes ?? 3
  if (!input.activeTabId || input.splitTabIds.length >= maxSecondary) return false
  if (input.draggedTabId) {
    return (
      input.draggedTabId !== input.activeTabId && !input.splitTabIds.includes(input.draggedTabId)
    )
  }
  if (input.draggedUrl) {
    return /^https?:\/\//i.test(input.draggedUrl.trim())
  }
  return false
}

export function resolveSplitDropSide(
  clientX: number,
  rectLeft: number,
  rectWidth: number
): SplitDropSide {
  if (!Number.isFinite(clientX) || !Number.isFinite(rectLeft) || rectWidth <= 0) return 'right'
  return clientX < rectLeft + rectWidth / 2 ? 'left' : 'right'
}

export function resolveSplitDropSlot(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
  paneCount: number,
  layout: SplitLayoutPreset = 'columns'
): SplitDropSlot {
  if (
    !Number.isFinite(clientX) ||
    !Number.isFinite(clientY) ||
    rect.width <= 0 ||
    rect.height <= 0
  ) {
    return 'right'
  }
  const relX = (clientX - rect.left) / rect.width
  const relY = (clientY - rect.top) / rect.height

  if (paneCount <= 1) {
    return relX < 0.5 ? 'left' : 'right'
  }

  const isLeft = relX < 0.5
  const isTop = relY < 0.5

  if (paneCount === 2) {
    if (isLeft) return isTop ? 'top-left' : 'bottom-left'
    return isTop ? 'top-right' : 'bottom-right'
  }

  // 3 panes -> 4-pane 2x2 completion
  if (layout === 'right-main') {
    if (!isLeft) return isTop ? 'top-right' : 'bottom-right'
    return isTop ? 'top-left' : 'bottom-left'
  }
  if (isLeft) return isTop ? 'top-left' : 'bottom-left'
  return isTop ? 'top-right' : 'bottom-right'
}

export function computeSplitDropOverlayBounds(rect: {
  left: number
  top: number
  width: number
  height: number
}): SplitOverlayBounds | null {
  const width = Math.round(rect.width)
  const height = Math.round(rect.height)
  if (width < 100 || height < 100) return null
  return {
    x: Math.max(0, Math.round(rect.left)),
    y: Math.max(0, Math.round(rect.top)),
    width,
    height
  }
}
