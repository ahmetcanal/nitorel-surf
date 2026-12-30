export type TabActivity =
  | { state: 'selected'; idleMs: 0 }
  | { state: 'background'; idleMs: number }
  | { state: 'unobserved'; idleMs: null }

/** Track foreground selection separately from speculative renderer mounting. */
export class TabLifecycle {
  private selected: string | null = null
  private backgroundSince = new Map<string, number>()

  select(id: string | null, now: number): void {
    if (id === this.selected) return
    if (this.selected !== null) this.backgroundSince.set(this.selected, now)
    this.selected = id
    if (id !== null) this.backgroundSince.delete(id)
  }

  forget(id: string): void {
    this.backgroundSince.delete(id)
    if (this.selected === id) this.selected = null
  }

  activity(id: string, now: number): TabActivity {
    if (id === this.selected) return { state: 'selected', idleMs: 0 }
    const since = this.backgroundSince.get(id)
    return since === undefined
      ? { state: 'unobserved', idleMs: null }
      : { state: 'background', idleMs: Math.max(0, now - since) }
  }

  clear(): void {
    this.selected = null
    this.backgroundSince.clear()
  }
}

export type TabProtection = {
  pinned: boolean
  mounted: boolean
  externalPage: boolean
  protectedView: boolean
  loading: boolean
  mediaReported: boolean
  formActivityObserved: boolean
  mediaActivityObserved: boolean
  pendingDownload: boolean
  pendingAIWork: boolean
  sleepAllowlisted?: boolean
}

/** Diagnostic only. Missing safety signals must never authorize discarding. */
export function inspectTabLifecycle(activity: TabActivity, protection: TabProtection) {
  const reasons: string[] = []
  if (activity.state !== 'background') reasons.push(activity.state)
  if (protection.pinned) reasons.push('pinned')
  if (!protection.mounted) reasons.push('not-mounted')
  if (!protection.externalPage) reasons.push('not-external-page')
  if (protection.protectedView) reasons.push('protected-view')
  if (protection.loading) reasons.push('loading')
  if (protection.mediaReported) reasons.push('media-reported')
  if (protection.formActivityObserved) reasons.push('form-activity')
  if (protection.mediaActivityObserved) reasons.push('media-activity')
  if (protection.pendingDownload) reasons.push('pending-download')
  if (protection.pendingAIWork) reasons.push('pending-ai-work')
  if (protection.sleepAllowlisted) reasons.push('sleep-allowlisted')
  return {
    ...activity,
    observedBlockers: reasons,
    unknownProtection: ['unsaved-form', 'silent-media', 'download', 'ai-work', 'session-state'],
    discardAllowed: false as const
  }
}

export const TAB_SLEEP_MINUTE_OPTIONS = [0, 15, 30, 60] as const
export type TabSleepMinutes = (typeof TAB_SLEEP_MINUTE_OPTIONS)[number]
export const DEFAULT_TAB_SLEEP_MINUTES: TabSleepMinutes = 30

export function normalizeTabSleepMinutes(value: unknown): TabSleepMinutes {
  if (
    typeof value === 'number' &&
    (TAB_SLEEP_MINUTE_OPTIONS as readonly number[]).includes(value)
  ) {
    return value as TabSleepMinutes
  }
  return DEFAULT_TAB_SLEEP_MINUTES
}

const MAX_SLEEP_ALLOWLIST_HOSTS = 100
const SLEEP_HOST_RE = /^([a-z0-9-]+\.)*[a-z0-9-]+$/

export function extractTabSleepHost(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  let host = ''
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      host = new URL(trimmed).hostname.toLowerCase()
    } catch {
      return null
    }
  } else {
    host = trimmed.toLowerCase()
    if (host.startsWith('*.')) host = host.slice(2)
    const slashIdx = host.indexOf('/')
    if (slashIdx !== -1) host = host.slice(0, slashIdx)
    const colonIdx = host.indexOf(':')
    if (colonIdx !== -1) host = host.slice(0, colonIdx)
  }
  host = host.replace(/^www\./, '').replace(/\.$/, '')
  if (
    !host ||
    host.length > 253 ||
    !SLEEP_HOST_RE.test(host) ||
    (!host.includes('.') && host !== 'localhost')
  )
    return null
  return host
}

export function normalizeTabSleepAllowlist(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const entry of raw) {
    const host = extractTabSleepHost(typeof entry === 'string' ? entry : '')
    if (!host || seen.has(host)) continue
    seen.add(host)
    out.push(host)
    if (out.length >= MAX_SLEEP_ALLOWLIST_HOSTS) break
  }
  return out
}

export function isHostInSleepAllowlist(
  urlOrHost: string | null | undefined,
  allowlist: readonly string[] | undefined
): boolean {
  if (!allowlist || allowlist.length === 0) return false
  const host = extractTabSleepHost(urlOrHost)
  if (!host) return false
  return allowlist.some((allowed) => host === allowed || host.endsWith(`.${allowed}`))
}

export function toggleTabSleepAllowlist(
  current: readonly string[] | undefined,
  urlOrHost: string
): { list: string[]; exempt: boolean } {
  const host = extractTabSleepHost(urlOrHost)
  const normalized = normalizeTabSleepAllowlist(current)
  if (!host) return { list: normalized, exempt: false }
  if (normalized.includes(host)) {
    return { list: normalized.filter((h) => h !== host), exempt: false }
  }
  return {
    list: [host, ...normalized].slice(0, MAX_SLEEP_ALLOWLIST_HOSTS),
    exempt: true
  }
}

/**
 * Opt-in memory saver policy for sleeping idle background web tabs.
 * Never sleeps selected, pinned, internal, loading, media-playing, form-edited,
 * protected, download-active, or AI-active tabs.
 */
export function canSleepTab(
  activity: TabActivity,
  protection: TabProtection,
  options: {
    enabled: boolean
    idleThresholdMs: number
  }
): { canSleep: boolean; reasons: string[] } {
  const reasons: string[] = []
  if (!options.enabled) reasons.push('disabled')
  if (options.idleThresholdMs <= 0) reasons.push('invalid-threshold')

  const report = inspectTabLifecycle(activity, protection)
  reasons.push(...report.observedBlockers)

  if (activity.state === 'background' && activity.idleMs < options.idleThresholdMs) {
    reasons.push('not-idle-long-enough')
  }

  return {
    canSleep: reasons.length === 0,
    reasons
  }
}

export const DEFAULT_MAX_LIVE_UNPINNED_TABS = 6
export const LRU_MIN_BACKGROUND_MS = 2 * 60_000

export type LruTabCandidate = {
  id: string
  activity: TabActivity
  protection: TabProtection
}

/**
 * Keeps live unpinned background renderers bounded under memory saver so opening many
 * PKM research tabs never balloons RAM/CPU, while still respecting every safety protection
 * and a minimum background grace period before sleeping.
 */
export function selectLruTabsToSleep(
  candidates: readonly LruTabCandidate[],
  maxLiveUnpinned = DEFAULT_MAX_LIVE_UNPINNED_TABS,
  minBackgroundMs = LRU_MIN_BACKGROUND_MS
): string[] {
  const limit = Math.max(1, Math.floor(maxLiveUnpinned))
  const liveUnpinnedCount = candidates.filter(
    (c) => !c.protection.pinned && c.protection.mounted
  ).length
  if (liveUnpinnedCount <= limit) return []

  const excess = liveUnpinnedCount - limit
  const eligible = candidates
    .filter((c) => {
      if (c.protection.pinned || !c.protection.mounted) return false
      return canSleepTab(c.activity, c.protection, {
        enabled: true,
        idleThresholdMs: minBackgroundMs
      }).canSleep
    })
    .sort((a, b) => {
      const aIdle = a.activity.state === 'background' ? a.activity.idleMs : 0
      const bIdle = b.activity.state === 'background' ? b.activity.idleMs : 0
      return bIdle - aIdle
    })

  return eligible.slice(0, excess).map((c) => c.id)
}

/**
 * Guard for an explicit user-triggered "Sleep Tab" action from the tab context menu.
 */
export function canManuallySleepTab(
  protection: Pick<
    TabProtection,
    'pinned' | 'mounted' | 'externalPage' | 'protectedView' | 'loading' | 'mediaReported'
  >
): { canSleep: boolean; reasons: string[] } {
  const reasons: string[] = []
  if (protection.pinned) reasons.push('pinned')
  if (!protection.mounted) reasons.push('not-mounted')
  if (!protection.externalPage) reasons.push('not-external-page')
  if (protection.protectedView) reasons.push('protected-view')
  if (protection.loading) reasons.push('loading')
  if (protection.mediaReported) reasons.push('media-reported')
  return {
    canSleep: reasons.length === 0,
    reasons
  }
}
