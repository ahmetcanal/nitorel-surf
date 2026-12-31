import { app, Notification } from 'electron'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { useLogScope } from '@deta/utils'
import { pickLang } from '@deta/utils/i18n'
import {
  computeRetryDelayMs,
  enqueueCaptureItem,
  getDueCaptureItems,
  parseCaptureQueueJson,
  recordCaptureAttemptFailure,
  removeCaptureItem,
  type QueuedCaptureItem,
  type QueuedCapturePayload
} from './nitorelCaptureQueuePolicy'

const log = useLogScope('Nitorel Capture Queue')
const QUEUE_FILE = 'nitorel-capture-queue.json'
const FLUSH_INITIAL_DELAY_MS = 15_000
const FLUSH_INTERVAL_MS = 60_000

export type FlushStepOutcome =
  | { status: 'ok' }
  | { status: 'signed-out' }
  | { status: 'retry'; detail: string }
  | { status: 'drop'; detail: string }

export type FlushQueueResult = {
  sent: number
  remaining: number
  signedOut: boolean
}

let flushing = false
let initialTimer: ReturnType<typeof setTimeout> | null = null
let periodicTimer: ReturnType<typeof setInterval> | null = null

function queuePath(): string {
  return join(app.getPath('userData'), QUEUE_FILE)
}

function readQueue(): QueuedCaptureItem[] {
  try {
    const raw = readFileSync(queuePath(), 'utf8')
    return parseCaptureQueueJson(raw)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    log.error('could not read offline capture queue', error)
    return []
  }
}

function writeQueue(items: readonly QueuedCaptureItem[]): void {
  const file = queuePath()
  const tmp = `${file}.tmp`
  try {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(tmp, JSON.stringify(items, null, 2), { encoding: 'utf8', mode: 0o600 })
    renameSync(tmp, file)
  } catch (error) {
    log.error('could not persist offline capture queue', error)
  }
}

export function getOfflineCaptureQueueCount(): number {
  return readQueue().length
}

export function enqueueOfflineCapture(
  payload: QueuedCapturePayload,
  lastError?: string
): QueuedCaptureItem {
  const now = Date.now()
  const item: QueuedCaptureItem = {
    id: randomUUID(),
    payload,
    createdAt: now,
    attempts: 1,
    nextAttemptAt: now + computeRetryDelayMs(1),
    ...(lastError ? { lastError: lastError.slice(0, 300) } : {})
  }
  const next = enqueueCaptureItem(readQueue(), item)
  writeQueue(next)
  log.log('queued offline capture', payload.kind, `pending=${next.length}`)
  return item
}

export async function flushOfflineCaptureQueue(
  executor: (payload: QueuedCapturePayload) => Promise<FlushStepOutcome>,
  opts?: { force?: boolean }
): Promise<FlushQueueResult> {
  if (flushing) {
    return { sent: 0, remaining: readQueue().length, signedOut: false }
  }
  const initial = readQueue()
  if (initial.length === 0) {
    return { sent: 0, remaining: 0, signedOut: false }
  }
  const now = Date.now()
  const due = opts?.force ? initial : getDueCaptureItems(initial, now)
  if (due.length === 0) {
    return { sent: 0, remaining: initial.length, signedOut: false }
  }

  flushing = true
  let current = initial
  let sent = 0
  let signedOut = false

  try {
    for (const item of due) {
      let outcome: FlushStepOutcome
      try {
        outcome = await executor(item.payload)
      } catch (error) {
        outcome = { status: 'retry', detail: String(error) }
      }

      if (outcome.status === 'signed-out') {
        signedOut = true
        break
      }

      if (outcome.status === 'ok') {
        current = removeCaptureItem(current, item.id)
        writeQueue(current)
        sent += 1
        continue
      }

      if (outcome.status === 'drop') {
        log.warn('dropping permanently invalid queued capture', item.payload.kind, outcome.detail)
        current = removeCaptureItem(current, item.id)
        writeQueue(current)
        continue
      }

      const updated = recordCaptureAttemptFailure(current, item.id, outcome.detail, Date.now())
      current = updated.queue
      writeQueue(current)
      if (updated.dropped) {
        log.warn('dropped queued capture after max retries', item.payload.kind, outcome.detail)
      }
      // Stop the current flush pass after a network failure instead of hammering endpoints.
      break
    }

    if (sent > 0 && Notification.isSupported()) {
      const body =
        sent === 1
          ? pickLang('Çevrimdışı bekleyen 1 kayıt gönderildi.', 'Sent 1 queued offline item.')
          : pickLang(
              `Çevrimdışı bekleyen ${sent} kayıt gönderildi.`,
              `Sent ${sent} queued offline items.`
            )
      new Notification({ title: 'Nitorel', body, silent: true }).show()
    }
    return { sent, remaining: current.length, signedOut }
  } finally {
    flushing = false
  }
}

export function startOfflineCaptureFlusher(
  executor: (payload: QueuedCapturePayload) => Promise<FlushStepOutcome>
): void {
  stopOfflineCaptureFlusher()
  initialTimer = setTimeout(() => {
    initialTimer = null
    void flushOfflineCaptureQueue(executor, { force: true })
  }, FLUSH_INITIAL_DELAY_MS)
  initialTimer.unref?.()

  periodicTimer = setInterval(() => {
    if (getOfflineCaptureQueueCount() === 0) return
    void flushOfflineCaptureQueue(executor)
  }, FLUSH_INTERVAL_MS)
  periodicTimer.unref?.()
}

export function stopOfflineCaptureFlusher(): void {
  if (initialTimer) {
    clearTimeout(initialTimer)
    initialTimer = null
  }
  if (periodicTimer) {
    clearInterval(periodicTimer)
    periodicTimer = null
  }
}
