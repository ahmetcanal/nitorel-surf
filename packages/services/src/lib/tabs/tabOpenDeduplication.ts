export type NewWindowRequestSource =
  | 'guest-window-open'
  | 'site-lock-navigation'
  | 'main-will-navigate'
  | 'context-menu'
  | 'app-menu'
  | 'local-document'
  | 'unknown'

const AUTOMATIC_OPEN_SOURCES = new Set<NewWindowRequestSource>([
  'guest-window-open',
  'site-lock-navigation',
  'main-will-navigate'
])

export function isAutomaticOpenSource(source?: NewWindowRequestSource): boolean {
  return source !== undefined && AUTOMATIC_OPEN_SOURCES.has(source)
}

/**
 * Normalizes ONLY protocol/host casing and redundant default ports while strictly
 * preserving pathname, query string, and hash verbatim so distinct preview builds,
 * tokens, or SPA routes are never merged.
 */
export function normalizeExactOpenUrl(raw: string): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    const protocol = parsed.protocol.toLowerCase()
    const hostname = parsed.hostname.toLowerCase()
    const isDefaultPort =
      (protocol === 'http:' && parsed.port === '80') ||
      (protocol === 'https:' && parsed.port === '443')
    const port = parsed.port && !isDefaultPort ? `:${parsed.port}` : ''
    return `${protocol}//${hostname}${port}${parsed.pathname}${parsed.search}${parsed.hash}`
  } catch {
    return null
  }
}

export interface AutoOpenTabSnapshot {
  id: string
  url: string
  workspaceId: string
  pinned: boolean
}

export interface AutoOpenTabOrigin {
  workspaceId: string
  requestedUrl: string
  source: NewWindowRequestSource
  openerWebContentsId?: number
  openedAt: number
}

export interface AutoOpenLookupInput {
  url: string
  workspaceId: string
  source?: NewWindowRequestSource
  openerWebContentsId?: number
  tabs: readonly AutoOpenTabSnapshot[]
}

export interface AutoOpenMatch<T> {
  kind: 'existing' | 'in-flight'
  tabId?: string
  promise?: Promise<T>
  matchedBy: 'current-url' | 'redirect-origin' | 'in-flight'
}

/**
 * Deduplicates repeated automatic tab-open intents (e.g. preview retries, rapid
 * double-triggers, or redirect chains) strictly within the target workspace.
 * Never merges intentional user opens, different query/hash URLs, or other workspaces.
 */
export class TabAutoOpenTracker<TTab extends { id: string } = { id: string }> {
  private readonly origins = new Map<string, AutoOpenTabOrigin>()
  private readonly inFlight = new Map<string, Promise<TTab>>()

  private inFlightKey(workspaceId: string, exactUrl: string): string {
    return `${workspaceId}\0${exactUrl}`
  }

  findExisting(input: AutoOpenLookupInput): AutoOpenMatch<TTab> | null {
    if (!isAutomaticOpenSource(input.source)) return null
    const exactUrl = normalizeExactOpenUrl(input.url)
    if (!exactUrl) return null

    const pending = this.inFlight.get(this.inFlightKey(input.workspaceId, exactUrl))
    if (pending) {
      return { kind: 'in-flight', promise: pending, matchedBy: 'in-flight' }
    }

    for (const tab of input.tabs) {
      if (tab.workspaceId !== input.workspaceId) continue
      const currentExact = normalizeExactOpenUrl(tab.url)
      if (currentExact && currentExact === exactUrl) {
        return { kind: 'existing', tabId: tab.id, matchedBy: 'current-url' }
      }
      const origin = this.origins.get(tab.id)
      if (origin && origin.workspaceId === input.workspaceId && origin.requestedUrl === exactUrl) {
        return { kind: 'existing', tabId: tab.id, matchedBy: 'redirect-origin' }
      }
    }

    return null
  }

  trackCreate(
    input: {
      url: string
      workspaceId: string
      source: NewWindowRequestSource
      openerWebContentsId?: number
      now?: number
    },
    createFn: () => Promise<TTab>
  ): Promise<TTab> {
    const exactUrl = normalizeExactOpenUrl(input.url)
    if (!exactUrl || !isAutomaticOpenSource(input.source)) {
      return createFn()
    }

    const key = this.inFlightKey(input.workspaceId, exactUrl)
    const existingPending = this.inFlight.get(key)
    if (existingPending) return existingPending

    const promise = Promise.resolve()
      .then(createFn)
      .then((tab) => {
        this.origins.set(tab.id, {
          workspaceId: input.workspaceId,
          requestedUrl: exactUrl,
          source: input.source,
          openerWebContentsId: input.openerWebContentsId,
          openedAt: input.now ?? Date.now()
        })
        return tab
      })
      .finally(() => {
        if (this.inFlight.get(key) === promise) {
          this.inFlight.delete(key)
        }
      })

    this.inFlight.set(key, promise)
    return promise
  }

  updateTabWorkspace(tabId: string, workspaceId: string): void {
    const origin = this.origins.get(tabId)
    if (origin) {
      origin.workspaceId = workspaceId
    }
  }

  forgetTab(tabId: string): void {
    this.origins.delete(tabId)
  }

  getOrigin(tabId: string): AutoOpenTabOrigin | undefined {
    return this.origins.get(tabId)
  }
}
