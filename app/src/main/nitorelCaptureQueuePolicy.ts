export type QueuedCapturePayload =
  | { kind: 'dump'; text: string; operationId: string }
  | { kind: 'day'; text: string; date: string; entryId: string }
  | { kind: 'marks'; url: string; note: string }
  | { kind: 'selection-dump'; quote: string; title: string; url: string; operationId: string }
  | {
      kind: 'selection-marks'
      quote: string
      title: string
      url: string
      comment: string
      collectionId: string | null
      operationId: string
    }
  | {
      kind: 'marks-collection'
      url: string
      title: string
      note: string
      collectionId: string
    }

export type QueuedCaptureItem = {
  id: string
  payload: QueuedCapturePayload
  createdAt: number
  attempts: number
  nextAttemptAt: number
  lastError?: string
}

export const MAX_CAPTURE_QUEUE_ITEMS = 200
export const MAX_CAPTURE_QUEUE_ATTEMPTS = 10
const BASE_RETRY_DELAY_MS = 30_000
const MAX_RETRY_DELAY_MS = 15 * 60_000

const TRANSIENT_HTTP_RE = /\bhttp_(0|429|502|503|504)\b/i
const PERMANENT_HTTP_RE = /\bhttp_(400|401|403|404|409|422)\b/i
const NON_JSON_2XX_RE = /non_json_response_http_2\d\d/i
const TRANSIENT_TRANSPORT_RE =
  /ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_CONNECTION_|ERR_TIMED_OUT|ERR_NETWORK_CHANGED|ERR_ADDRESS_UNREACHABLE|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|AbortError|fetch failed|Failed to fetch|network|Unexpected Nitorel bridge page|bridge page failed/i

export function isTransientCaptureError(detail?: string): boolean {
  if (!detail) return false
  if (NON_JSON_2XX_RE.test(detail)) return false
  if (PERMANENT_HTTP_RE.test(detail)) return false
  return TRANSIENT_HTTP_RE.test(detail) || TRANSIENT_TRANSPORT_RE.test(detail)
}

export function computeRetryDelayMs(attempts: number): number {
  const step = Math.max(0, Math.min(10, Math.floor(attempts) - 1))
  return Math.min(MAX_RETRY_DELAY_MS, BASE_RETRY_DELAY_MS * 2 ** step)
}

function dedupeKey(payload: QueuedCapturePayload): string {
  switch (payload.kind) {
    case 'dump':
    case 'selection-dump':
    case 'selection-marks':
      return `${payload.kind}:${payload.operationId}`
    case 'day':
      return `day:${payload.entryId}`
    case 'marks':
      return `marks:${payload.url}`
    case 'marks-collection':
      return `marks-collection:${payload.collectionId}:${payload.url}`
  }
}

export function enqueueCaptureItem(
  queue: readonly QueuedCaptureItem[],
  item: QueuedCaptureItem,
  maxItems = MAX_CAPTURE_QUEUE_ITEMS
): QueuedCaptureItem[] {
  const key = dedupeKey(item.payload)
  const filtered = queue.filter((existing) => dedupeKey(existing.payload) !== key)
  filtered.push(item)
  if (filtered.length <= maxItems) return filtered
  return filtered.slice(filtered.length - maxItems)
}

export function removeCaptureItem(
  queue: readonly QueuedCaptureItem[],
  id: string
): QueuedCaptureItem[] {
  return queue.filter((item) => item.id !== id)
}

export function recordCaptureAttemptFailure(
  queue: readonly QueuedCaptureItem[],
  id: string,
  error: string,
  now: number,
  maxAttempts = MAX_CAPTURE_QUEUE_ATTEMPTS
): { queue: QueuedCaptureItem[]; dropped: boolean } {
  let dropped = false
  const next: QueuedCaptureItem[] = []
  for (const item of queue) {
    if (item.id !== id) {
      next.push(item)
      continue
    }
    const attempts = item.attempts + 1
    if (attempts >= maxAttempts) {
      dropped = true
      continue
    }
    next.push({
      ...item,
      attempts,
      nextAttemptAt: now + computeRetryDelayMs(attempts),
      lastError: error.slice(0, 300)
    })
  }
  return { queue: next, dropped }
}

export function getDueCaptureItems(
  queue: readonly QueuedCaptureItem[],
  now: number
): QueuedCaptureItem[] {
  return queue.filter((item) => item.nextAttemptAt <= now)
}

function isValidPayload(raw: unknown): raw is QueuedCapturePayload {
  if (!raw || typeof raw !== 'object') return false
  const p = raw as Record<string, unknown>
  switch (p.kind) {
    case 'dump':
      return typeof p.text === 'string' && p.text.length > 0 && typeof p.operationId === 'string'
    case 'day':
      return (
        typeof p.text === 'string' &&
        p.text.length > 0 &&
        typeof p.date === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(p.date) &&
        typeof p.entryId === 'string'
      )
    case 'marks':
      return typeof p.url === 'string' && p.url.length > 0 && typeof p.note === 'string'
    case 'selection-dump':
      return (
        typeof p.quote === 'string' &&
        typeof p.title === 'string' &&
        typeof p.url === 'string' &&
        typeof p.operationId === 'string'
      )
    case 'selection-marks':
      return (
        typeof p.quote === 'string' &&
        typeof p.title === 'string' &&
        typeof p.url === 'string' &&
        typeof p.comment === 'string' &&
        (p.collectionId === null || typeof p.collectionId === 'string') &&
        typeof p.operationId === 'string'
      )
    case 'marks-collection':
      return (
        typeof p.url === 'string' &&
        typeof p.title === 'string' &&
        typeof p.note === 'string' &&
        typeof p.collectionId === 'string' &&
        p.collectionId.length > 0
      )
    default:
      return false
  }
}

export function parseCaptureQueueJson(raw: string): QueuedCaptureItem[] {
  if (!raw.trim()) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  const items: QueuedCaptureItem[] = []
  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object') continue
    const e = entry as Record<string, unknown>
    if (
      typeof e.id !== 'string' ||
      !e.id ||
      typeof e.createdAt !== 'number' ||
      !Number.isFinite(e.createdAt) ||
      typeof e.attempts !== 'number' ||
      !Number.isFinite(e.attempts) ||
      typeof e.nextAttemptAt !== 'number' ||
      !Number.isFinite(e.nextAttemptAt) ||
      !isValidPayload(e.payload)
    ) {
      continue
    }
    items.push({
      id: e.id,
      payload: e.payload,
      createdAt: e.createdAt,
      attempts: Math.max(0, Math.floor(e.attempts)),
      nextAttemptAt: e.nextAttemptAt,
      ...(typeof e.lastError === 'string' ? { lastError: e.lastError } : {})
    })
  }
  return items.slice(-MAX_CAPTURE_QUEUE_ITEMS)
}
