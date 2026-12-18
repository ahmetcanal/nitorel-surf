// The public Nito page owns its same-origin API and local browser memory.
export const NITO_PANEL_URL = 'https://nitorel.com/nito.html?surface=surf'

export function isNitoPanelUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl) return false
  try {
    const url = new URL(rawUrl)
    return (
      url.origin === 'https://nitorel.com' &&
      !url.username &&
      !url.password &&
      url.pathname === '/nito.html' &&
      url.searchParams.get('surface') === 'surf'
    )
  } catch {
    return false
  }
}
