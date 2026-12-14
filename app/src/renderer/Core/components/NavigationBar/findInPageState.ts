export interface FindInPageMatchResult {
  requestId?: number
  activeMatchOrdinal: number
  matches: number
  finalUpdate?: boolean
}

export function isStaleFindResult(
  expectedRequestId: number,
  resultRequestId: number | undefined
): boolean {
  return (
    expectedRequestId > 0 &&
    typeof resultRequestId === 'number' &&
    resultRequestId !== expectedRequestId
  )
}

export function formatFindMatchCounter(
  query: string,
  matches: number,
  activeMatchOrdinal: number,
  hasResult: boolean
): string {
  if (!query) return ''
  if (!hasResult) return ''
  if (matches <= 0) return '0 / 0'
  const current = Math.min(Math.max(1, activeMatchOrdinal), matches)
  return `${current} / ${matches}`
}
