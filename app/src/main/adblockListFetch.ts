/**
 * Filter-list download for the ad blocker (no Electron imports; tested by
 * scripts/test-adblock-list-fetch.mjs).
 *
 * The lists are parsed in a worker thread, but Node's own fetch there ignores Chromium's proxy
 * settings, so a first launch behind a proxy (or with a flaky connection) left the browser with
 * no blocking at all for the whole session. The worker now asks the main process for each list;
 * the main process downloads it through Chromium's network stack (`net.fetch`), and a failed
 * first build is retried on a backoff instead of giving up until the next launch.
 */

const LIST_ORIGIN = 'https://raw.githubusercontent.com'
const LIST_PATH_PREFIX = '/ghostery/adblocker/'

/** Only Ghostery's published filter lists and resources may be fetched for the worker. */
export function isAdblockListUrl(raw: unknown): boolean {
  if (typeof raw !== 'string' || raw.length > 512) return false
  try {
    const url = new URL(raw)
    return (
      url.origin === LIST_ORIGIN &&
      !url.username &&
      !url.password &&
      url.pathname.startsWith(LIST_PATH_PREFIX) &&
      !url.pathname.includes('..') &&
      (url.pathname.endsWith('.txt') || url.pathname.endsWith('.json'))
    )
  } catch {
    return false
  }
}

/** Waits before each new try when the first list build fails (no cached engine). */
export const ADBLOCK_RETRY_DELAYS_MS = [30_000, 2 * 60_000, 10 * 60_000, 30 * 60_000] as const

export type ListFetchRequest = { type: 'fetch'; id: number; url: string }
export type ListFetchReply = { type: 'fetch-result'; id: number; text?: string; error?: string }

export function isListFetchRequest(msg: unknown): msg is ListFetchRequest {
  if (!msg || typeof msg !== 'object') return false
  const m = msg as Record<string, unknown>
  return m.type === 'fetch' && Number.isInteger(m.id) && typeof m.url === 'string'
}

/** Answers one worker request with `download` (the main process passes `net.fetch`). */
export async function answerListFetch(
  request: ListFetchRequest,
  download: (url: string) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>
): Promise<ListFetchReply> {
  if (!isAdblockListUrl(request.url)) {
    return { type: 'fetch-result', id: request.id, error: 'url_not_allowed' }
  }
  try {
    const response = await download(request.url)
    if (!response.ok) return { type: 'fetch-result', id: request.id, error: `http_${response.status}` }
    return { type: 'fetch-result', id: request.id, text: await response.text() }
  } catch (err) {
    return { type: 'fetch-result', id: request.id, error: String(err) }
  }
}

/**
 * A `fetch` for the worker that only supports what the Ghostery engine uses
 * (`fetch(url).then((r) => r.text())`), served by the main process.
 */
export function createBridgedFetch(post: (msg: ListFetchRequest) => void) {
  let nextId = 0
  const pending = new Map<number, { resolve: (text: string) => void; reject: (e: Error) => void }>()
  const fetch = (url: string) =>
    new Promise<{ ok: true; status: 200; text(): Promise<string> }>((resolve, reject) => {
      const id = ++nextId
      pending.set(id, {
        resolve: (text) => resolve({ ok: true, status: 200, text: async () => text }),
        reject
      })
      post({ type: 'fetch', id, url: String(url) })
    })
  const receive = (msg: unknown) => {
    if (!msg || typeof msg !== 'object') return
    const reply = msg as ListFetchReply
    if (reply.type !== 'fetch-result') return
    const waiter = pending.get(reply.id)
    if (!waiter) return
    pending.delete(reply.id)
    if (typeof reply.text === 'string') waiter.resolve(reply.text)
    else waiter.reject(new Error(reply.error || 'list_fetch_failed'))
  }
  return { fetch, receive }
}
