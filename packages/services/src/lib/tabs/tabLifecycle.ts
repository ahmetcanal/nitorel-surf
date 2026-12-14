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
