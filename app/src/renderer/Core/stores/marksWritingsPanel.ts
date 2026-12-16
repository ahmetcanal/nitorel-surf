export const MARKS_WRITINGS_URL = 'https://marks.nitorel.com/app?view=folio&yaz=1'

export function isMarksWritingsUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl) return false
  try {
    const parsed = new URL(rawUrl)
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname.toLowerCase() === 'marks.nitorel.com' &&
      parsed.pathname.replace(/\/+$/, '') === '/app' &&
      parsed.searchParams.get('view') === 'folio'
    )
  } catch {
    return false
  }
}
