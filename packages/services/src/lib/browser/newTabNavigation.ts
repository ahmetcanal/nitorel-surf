export type NewTabViewLocation = 'tab' | 'sidebar' | null | undefined

function stripTrailingSlashes(value: string): string {
  let end = value.length
  while (end > 0 && value.charCodeAt(end - 1) === 47) {
    end -= 1
  }
  return end === value.length ? value : value.slice(0, end)
}

export function isNewTabHomeUrl(url: string | null | undefined): boolean {
  if (!url) return false
  const normalized = stripTrailingSlashes(url).toLowerCase()
  return (
    normalized === 'surf://notebook' ||
    normalized === 'surf://surf/notebook' ||
    normalized === 'surf://new' ||
    normalized === 'surf://surf/new'
  )
}

/**
 * Navigation submitted from the Araştırma Masası capture/search box stays in the
 * current tab (preserving tab ID) unless explicitly requested in a new tab or
 * triggered from the sidebar.
 */
export function resolveNewTabSubmitTarget(
  viewLocation: NewTabViewLocation,
  explicitNewTab = false
): 'active_tab' | 'tab' {
  if (explicitNewTab) return 'tab'
  if (viewLocation === 'sidebar') return 'tab'
  return 'active_tab'
}

export function resolveNavigationInput(
  rawInput: string,
  parseLocation: (value: string) => string | null,
  getSearchUrl: (query: string) => string
): string | null {
  const trimmed = rawInput.trim()
  if (!trimmed) return null
  return parseLocation(trimmed) ?? getSearchUrl(trimmed)
}
