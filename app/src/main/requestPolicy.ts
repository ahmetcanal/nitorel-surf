type Decision = { cancel?: boolean; redirectURL?: string }
type Handler<T> = (details: T, reply: (decision: Decision) => void) => void

/**
 * Synchronous fast-path + async fallback for Electron `webRequest.onBeforeRequest`.
 * A later hook may never undo a denial; first redirect is retained unless another hook denies.
 * When all handlers reply synchronously (the hot path for every subresource), zero Promises
 * and zero timers are allocated.
 */
export function runBeforeRequestPolicyFast<T>(
  details: T,
  handlers: readonly Handler<T>[],
  onComplete: (decision: Decision) => void,
  timeoutMs = 5000
): void {
  let redirectURL: string | undefined
  const len = handlers.length

  for (let i = 0; i < len; i++) {
    const handler = handlers[i]
    let settled = false
    let syncDecision: Decision | undefined

    const finishSyncOrAsync = (raw: Decision) => {
      if (settled) return
      settled = true
      syncDecision = raw && typeof raw === 'object' ? raw : { cancel: true }
    }

    let asyncDeferred = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const asyncReply = (raw: Decision) => {
      if (!asyncDeferred) {
        finishSyncOrAsync(raw)
        return
      }
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      const decision = raw && typeof raw === 'object' ? raw : { cancel: true }
      if (decision.cancel) {
        onComplete({ cancel: true })
        return
      }
      if (!redirectURL && decision.redirectURL) redirectURL = decision.redirectURL
      // Continue remaining handlers
      if (i + 1 >= len) {
        onComplete(redirectURL ? { redirectURL } : {})
        return
      }
      void runBeforeRequestPolicy(details, handlers.slice(i + 1), timeoutMs).then(
        (rest) => {
          if (rest.cancel) onComplete({ cancel: true })
          else onComplete(redirectURL ? { redirectURL } : rest)
        },
        () => onComplete({ cancel: true })
      )
    }

    try {
      handler(details, asyncReply)
    } catch {
      onComplete({ cancel: true })
      return
    }

    if (settled) {
      const decision = syncDecision!
      if (decision.cancel) {
        onComplete({ cancel: true })
        return
      }
      if (!redirectURL && decision.redirectURL) redirectURL = decision.redirectURL
    } else {
      asyncDeferred = true
      timer = setTimeout(() => asyncReply({ cancel: true }), timeoutMs)
      return
    }
  }

  onComplete(redirectURL ? { redirectURL } : {})
}

/** A later hook may never undo a denial. Await asynchronous callbacks too.
 * First redirect is retained unless another hook denies the request.
 */
export async function runBeforeRequestPolicy<T>(
  details: T,
  handlers: readonly Handler<T>[],
  timeoutMs = 5000
): Promise<Decision> {
  return new Promise<Decision>((resolve) => {
    runBeforeRequestPolicyFast(details, handlers, resolve, timeoutMs)
  })
}
