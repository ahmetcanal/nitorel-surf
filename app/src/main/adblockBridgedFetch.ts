import type { ListFetchReply, ListFetchRequest } from './adblockListFetch'

// Worker-only: this module must stay out of the main process's import graph. When the
// worker and the main process share a module, Rollup puts it in a shared chunk inside
// app.asar, and the unpacked worker (app.asar.unpacked/out/main/adblockEngine.js) cannot
// load it, so the ad block engine never builds in packaged apps.

export interface BridgedFetch {
  fetch(url: string): Promise<{ ok: true; status: 200; text(): Promise<string> }>
  receive(msg: unknown): void
}

/**
 * A `fetch` for the worker that only supports what the Ghostery engine uses
 * (`fetch(url).then((r) => r.text())`), served by the main process.
 */
export function createBridgedFetch(post: (msg: ListFetchRequest) => void): BridgedFetch {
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
