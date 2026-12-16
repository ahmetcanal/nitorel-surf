export const APP_SIDEBAR_WIDTH_MIN = 360
export const APP_SIDEBAR_WIDTH_MAX = 600
export const SIDEBAR_MAIN_VIEW_MIN_WIDTH = 500

export function getMaxAppSidebarWidth(viewportWidth: number): number {
  if (!Number.isFinite(viewportWidth)) return APP_SIDEBAR_WIDTH_MAX
  return Math.max(
    APP_SIDEBAR_WIDTH_MIN,
    Math.min(APP_SIDEBAR_WIDTH_MAX, Math.floor(viewportWidth) - SIDEBAR_MAIN_VIEW_MIN_WIDTH)
  )
}

export function clampAppSidebarWidth(desiredWidth: number, viewportWidth: number): number {
  const max = getMaxAppSidebarWidth(viewportWidth)
  if (!Number.isFinite(desiredWidth)) return max
  return Math.max(APP_SIDEBAR_WIDTH_MIN, Math.min(desiredWidth, max))
}
