// The independent Surf assistant is served by Surf's own first-party web worker.
export const NITO_PANEL_URL = 'https://nitorel.surf/sor'

export function isNitoPanelUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl) return false
  try {
    const url = new URL(rawUrl)
    return (
      url.origin === 'https://nitorel.surf' &&
      !url.username &&
      !url.password &&
      url.pathname === '/sor' &&
      !url.search &&
      !url.hash
    )
  } catch {
    return false
  }
}
