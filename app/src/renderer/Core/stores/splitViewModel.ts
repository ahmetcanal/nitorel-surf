export const SPLIT_RATIO_STORAGE_KEY = 'nitorel-split-ratio-v1'
export const SPLIT_LAYOUT_STORAGE_KEY = 'nitorel-split-layout-v1'
export const MIN_SPLIT_RATIO = 25
export const MAX_SPLIT_RATIO = 75
export const DEFAULT_SPLIT_RATIO = 50
export const MAX_SPLIT_PANES = 4

export type SplitLayoutPreset = 'columns' | 'left-main' | 'right-main' | 'grid'

export type SplitDropSlot =
  | 'left'
  | 'right'
  | 'top-left'
  | 'bottom-left'
  | 'top-right'
  | 'bottom-right'

export type SplitGroup = {
  id: string
  tabIds: string[]
  layout: SplitLayoutPreset
  ratio: number
  secondaryRatio: number
}

export type SplitViewState = {
  secondaryTabId: string | null
  extraTabIds?: string[]
  ratio: number
  groups?: SplitGroup[]
}

export function clampSplitRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return DEFAULT_SPLIT_RATIO
  return Math.max(MIN_SPLIT_RATIO, Math.min(MAX_SPLIT_RATIO, Math.round(ratio * 10) / 10))
}

function normalizeLayoutForCount(
  layout: SplitLayoutPreset | undefined,
  count: number
): SplitLayoutPreset {
  if (count <= 2) return 'columns'
  if (count === 3) return layout === 'right-main' ? 'right-main' : 'left-main'
  return 'grid'
}

function makeGroupId(tabIds: readonly string[]): string {
  return `split-${tabIds[0] ?? 'group'}`
}

function normalizeGroups(rawGroups: unknown, fallbackRatio: number): SplitGroup[] {
  if (!Array.isArray(rawGroups)) return []
  const usedTabs = new Set<string>()
  const result: SplitGroup[] = []
  for (const item of rawGroups) {
    if (!item || typeof item !== 'object') continue
    const raw = item as Partial<SplitGroup>
    const rawIds = Array.isArray(raw.tabIds)
      ? raw.tabIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : []
    const unique: string[] = []
    for (const id of rawIds) {
      if (usedTabs.has(id) || unique.length >= MAX_SPLIT_PANES) continue
      usedTabs.add(id)
      unique.push(id)
    }
    if (unique.length < 2) continue
    result.push({
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : makeGroupId(unique),
      tabIds: unique,
      layout: normalizeLayoutForCount(raw.layout, unique.length),
      ratio: clampSplitRatio(typeof raw.ratio === 'number' ? raw.ratio : fallbackRatio),
      secondaryRatio: clampSplitRatio(
        typeof raw.secondaryRatio === 'number' ? raw.secondaryRatio : DEFAULT_SPLIT_RATIO
      )
    })
  }
  return result
}

export function loadSplitRatio(storage?: Pick<Storage, 'getItem'> | null): number {
  if (!storage) return DEFAULT_SPLIT_RATIO
  try {
    const raw = Number(storage.getItem(SPLIT_RATIO_STORAGE_KEY))
    return Number.isFinite(raw) ? clampSplitRatio(raw) : DEFAULT_SPLIT_RATIO
  } catch {
    return DEFAULT_SPLIT_RATIO
  }
}

export function saveSplitRatio(ratio: number, storage?: Pick<Storage, 'setItem'> | null): void {
  if (!storage) return
  try {
    storage.setItem(SPLIT_RATIO_STORAGE_KEY, String(clampSplitRatio(ratio)))
  } catch {
    // ignore storage errors
  }
}

export function loadSplitViewState(storage?: Pick<Storage, 'getItem'> | null): SplitViewState {
  const fallbackRatio = loadSplitRatio(storage)
  if (!storage) return { secondaryTabId: null, ratio: fallbackRatio }
  try {
    const raw = storage.getItem(SPLIT_LAYOUT_STORAGE_KEY)
    if (!raw) return { secondaryTabId: null, ratio: fallbackRatio }
    const parsed = JSON.parse(raw) as Partial<SplitViewState>
    const ratio =
      typeof parsed.ratio === 'number' && Number.isFinite(parsed.ratio)
        ? clampSplitRatio(parsed.ratio)
        : fallbackRatio
    const groups = normalizeGroups(parsed.groups, ratio)
    const ids = [
      typeof parsed.secondaryTabId === 'string' ? parsed.secondaryTabId : null,
      ...(Array.isArray(parsed.extraTabIds)
        ? parsed.extraTabIds.filter((id): id is string => typeof id === 'string')
        : [])
    ].filter((id): id is string => Boolean(id))
    const unique = [...new Set(ids)].slice(0, 3)
    return {
      secondaryTabId: unique[0] ?? null,
      ...(unique.length > 1 ? { extraTabIds: unique.slice(1) } : {}),
      ...(groups.length > 0 ? { groups } : {}),
      ratio
    }
  } catch {
    return { secondaryTabId: null, ratio: fallbackRatio }
  }
}

export function saveSplitViewState(
  state: SplitViewState,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  if (!storage) return
  try {
    const ids = getSplitTabIds(state)
    const groups = getSplitGroups(state)
    const payload: SplitViewState = {
      secondaryTabId: ids[0] ?? null,
      ...(ids.length > 1 ? { extraTabIds: ids.slice(1) } : {}),
      ...(groups.length > 0 ? { groups } : {}),
      ratio: clampSplitRatio(state.ratio)
    }
    storage.setItem(SPLIT_LAYOUT_STORAGE_KEY, JSON.stringify(payload))
    storage.setItem(SPLIT_RATIO_STORAGE_KEY, String(payload.ratio))
  } catch {
    // ignore storage errors
  }
}

export function getSplitGroups(state: SplitViewState): SplitGroup[] {
  return Array.isArray(state.groups) ? state.groups : []
}

export function findSplitGroupForTab(
  state: SplitViewState,
  tabId: string | null | undefined
): SplitGroup | null {
  if (!tabId) return null
  return getSplitGroups(state).find((group) => group.tabIds.includes(tabId)) ?? null
}

export function isTabInAnySplitGroup(
  state: SplitViewState,
  tabId: string | null | undefined
): boolean {
  return findSplitGroupForTab(state, tabId) !== null
}

export function getGroupSiblingTabIds(
  state: SplitViewState,
  tabId: string | null | undefined
): string[] {
  const group = findSplitGroupForTab(state, tabId)
  if (!group || !tabId) return []
  return group.tabIds.filter((id) => id !== tabId)
}

function groupsEqual(a: readonly SplitGroup[], b: readonly SplitGroup[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const ga = a[i]
    const gb = b[i]
    if (
      ga.id !== gb.id ||
      ga.layout !== gb.layout ||
      ga.ratio !== gb.ratio ||
      ga.secondaryRatio !== gb.secondaryRatio ||
      ga.tabIds.length !== gb.tabIds.length ||
      ga.tabIds.some((id, idx) => id !== gb.tabIds[idx])
    ) {
      return false
    }
  }
  return true
}

function withGroups(current: SplitViewState, groups: SplitGroup[]): SplitViewState {
  const prev = getSplitGroups(current)
  if (groupsEqual(prev, groups)) return current
  const next: SplitViewState = {
    ...current,
    secondaryTabId: groups[0]?.tabIds[1] ?? null,
    ratio: groups[0]?.ratio ?? current.ratio
  }
  delete next.extraTabIds
  if (groups[0] && groups[0].tabIds.length > 2) {
    next.extraTabIds = groups[0].tabIds.slice(2)
  }
  if (groups.length > 0) {
    next.groups = groups
  } else {
    delete next.groups
  }
  return next
}

/**
 * Adds `incomingTabId` into a SplitGroup with `anchorTabId` at the requested drop slot.
 * Preserves all other split groups intact and never duplicates a tab across groups.
 */
export function tileTabIntoSplitGroup(
  current: SplitViewState,
  anchorTabId: string | null,
  incomingTabId: string,
  slot: SplitDropSlot = 'right'
): SplitViewState {
  if (!anchorTabId || !incomingTabId || anchorTabId === incomingTabId) return current

  // First detach incomingTabId from any other split group it might belong to.
  const cleaned: SplitGroup[] = []
  let targetIndex = -1
  for (const group of getSplitGroups(current)) {
    if (group.tabIds.includes(anchorTabId)) {
      if (group.tabIds.includes(incomingTabId)) {
        // Already in the same group; nothing to add.
        return current
      }
      if (group.tabIds.length >= MAX_SPLIT_PANES) {
        return current
      }
      targetIndex = cleaned.length
      cleaned.push(group)
      continue
    }
    const remaining = group.tabIds.filter((id) => id !== incomingTabId)
    if (remaining.length >= 2) {
      cleaned.push({
        ...group,
        tabIds: remaining,
        layout: normalizeLayoutForCount(group.layout, remaining.length)
      })
    }
  }

  if (targetIndex === -1) {
    const placeLeft = slot === 'left' || slot === 'top-left' || slot === 'bottom-left'
    const tabIds = placeLeft ? [incomingTabId, anchorTabId] : [anchorTabId, incomingTabId]
    const created: SplitGroup = {
      id: makeGroupId(tabIds),
      tabIds,
      layout: 'columns',
      ratio: clampSplitRatio(current.ratio),
      secondaryRatio: DEFAULT_SPLIT_RATIO
    }
    return withGroups(current, [...cleaned, created])
  }

  const target = cleaned[targetIndex]
  let nextTabIds: string[]
  let nextLayout: SplitLayoutPreset

  if (target.tabIds.length === 2) {
    const [leftId, rightId] = target.tabIds
    if (slot === 'top-right') {
      nextTabIds = [leftId, incomingTabId, rightId]
      nextLayout = 'left-main'
    } else if (slot === 'bottom-right' || slot === 'right') {
      nextTabIds = [leftId, rightId, incomingTabId]
      nextLayout = 'left-main'
    } else if (slot === 'top-left') {
      nextTabIds = [incomingTabId, rightId, leftId]
      nextLayout = 'right-main'
    } else {
      // 'bottom-left' or 'left'
      nextTabIds = [leftId, rightId, incomingTabId]
      nextLayout = 'right-main'
    }
  } else {
    // 3 panes -> 4-pane 2x2 grid: [top-left, top-right, bottom-left, bottom-right]
    const [p0, p1, p2] = target.tabIds
    if (target.layout === 'right-main') {
      // Currently: p0=top-left, p1=full-right, p2=bottom-left
      if (slot === 'top-right') {
        nextTabIds = [p0, incomingTabId, p2, p1]
      } else if (slot === 'top-left') {
        nextTabIds = [incomingTabId, p1, p0, p2]
      } else {
        nextTabIds = [p0, p1, p2, incomingTabId]
      }
    } else {
      // 'left-main': p0=full-left, p1=top-right, p2=bottom-right
      if (slot === 'top-left') {
        nextTabIds = [incomingTabId, p1, p0, p2]
      } else if (slot === 'bottom-left' || slot === 'left') {
        nextTabIds = [p0, p1, incomingTabId, p2]
      } else if (slot === 'top-right') {
        nextTabIds = [p0, incomingTabId, p2, p1]
      } else {
        nextTabIds = [p0, p1, p2, incomingTabId]
      }
    }
    nextLayout = 'grid'
  }

  const nextGroups = cleaned.map((group, idx) =>
    idx === targetIndex ? { ...group, tabIds: nextTabIds, layout: nextLayout } : group
  )
  return withGroups(current, nextGroups)
}

export function removeTabFromSplitGroupsState(
  current: SplitViewState,
  tabId: string
): SplitViewState {
  if (!tabId) return current
  const groups = getSplitGroups(current)
  if (groups.length === 0) {
    return removeSplitState(current, tabId)
  }
  const nextGroups: SplitGroup[] = []
  for (const group of groups) {
    if (!group.tabIds.includes(tabId)) {
      nextGroups.push(group)
      continue
    }
    const remaining = group.tabIds.filter((id) => id !== tabId)
    if (remaining.length >= 2) {
      nextGroups.push({
        ...group,
        tabIds: remaining,
        layout: normalizeLayoutForCount(group.layout, remaining.length)
      })
    }
  }
  return withGroups(current, nextGroups)
}

export function dissolveSplitGroupState(current: SplitViewState, groupId: string): SplitViewState {
  const groups = getSplitGroups(current)
  const nextGroups = groups.filter((group) => group.id !== groupId)
  return withGroups(current, nextGroups)
}

export function swapSplitGroupPanesState(current: SplitViewState, groupId: string): SplitViewState {
  const groups = getSplitGroups(current)
  const nextGroups = groups.map((group) => {
    if (group.id !== groupId || group.tabIds.length < 2) return group
    const copy = [...group.tabIds]
    ;[copy[0], copy[1]] = [copy[1], copy[0]]
    return { ...group, tabIds: copy }
  })
  return withGroups(current, nextGroups)
}

export function setSplitGroupRatioState(
  current: SplitViewState,
  groupId: string,
  ratio: number
): SplitViewState {
  const clamped = clampSplitRatio(ratio)
  const groups = getSplitGroups(current)
  if (groups.length === 0) {
    return current.ratio === clamped ? current : { ...current, ratio: clamped }
  }
  const nextGroups = groups.map((group) =>
    group.id === groupId ? { ...group, ratio: clamped } : group
  )
  return withGroups(current, nextGroups)
}

export function setSplitGroupSecondaryRatioState(
  current: SplitViewState,
  groupId: string,
  secondaryRatio: number
): SplitViewState {
  const clamped = clampSplitRatio(secondaryRatio)
  const groups = getSplitGroups(current)
  const nextGroups = groups.map((group) =>
    group.id === groupId ? { ...group, secondaryRatio: clamped } : group
  )
  return withGroups(current, nextGroups)
}

/**
 * Reconciles persistent SplitGroups against currently open tabs.
 * Never destroys or mutates a group simply because the user focused another tab or opened a new tab!
 */
export function reconcileSplitGroupsState(
  current: SplitViewState,
  openTabIds: readonly string[]
): SplitViewState {
  const valid = new Set(openTabIds)
  const groups = getSplitGroups(current)
  if (groups.length === 0) {
    return current
  }
  const nextGroups: SplitGroup[] = []
  for (const group of groups) {
    const remaining = group.tabIds.filter((id) => valid.has(id))
    if (remaining.length >= 2) {
      nextGroups.push({
        ...group,
        tabIds: remaining,
        layout: normalizeLayoutForCount(group.layout, remaining.length)
      })
    }
  }
  return withGroups(current, nextGroups)
}

export function splitGroupPaneGeometry(
  index: number,
  group: Pick<SplitGroup, 'layout' | 'ratio' | 'secondaryRatio' | 'tabIds'>
): { x: string; y: string; width: string; height: string } {
  const rx = `${clampSplitRatio(group.ratio)}%`
  const ry = `${clampSplitRatio(group.secondaryRatio)}%`
  const count = group.tabIds.length

  if (count <= 2 || group.layout === 'columns') {
    if (index === 0) {
      return { x: '0px', y: '0px', width: `calc(${rx} - 3px)`, height: '100%' }
    }
    return { x: `calc(${rx} + 3px)`, y: '0px', width: `calc(100% - ${rx} - 3px)`, height: '100%' }
  }

  if (count === 3 && group.layout === 'right-main') {
    // 0: top-left, 1: full-right, 2: bottom-left
    if (index === 0) {
      return { x: '0px', y: '0px', width: `calc(${rx} - 3px)`, height: `calc(${ry} - 3px)` }
    }
    if (index === 1) {
      return { x: `calc(${rx} + 3px)`, y: '0px', width: `calc(100% - ${rx} - 3px)`, height: '100%' }
    }
    return {
      x: '0px',
      y: `calc(${ry} + 3px)`,
      width: `calc(${rx} - 3px)`,
      height: `calc(100% - ${ry} - 3px)`
    }
  }

  if (count === 3) {
    // 'left-main': 0: full-left, 1: top-right, 2: bottom-right
    if (index === 0) {
      return { x: '0px', y: '0px', width: `calc(${rx} - 3px)`, height: '100%' }
    }
    if (index === 1) {
      return {
        x: `calc(${rx} + 3px)`,
        y: '0px',
        width: `calc(100% - ${rx} - 3px)`,
        height: `calc(${ry} - 3px)`
      }
    }
    return {
      x: `calc(${rx} + 3px)`,
      y: `calc(${ry} + 3px)`,
      width: `calc(100% - ${rx} - 3px)`,
      height: `calc(100% - ${ry} - 3px)`
    }
  }

  // 4-pane 2x2 grid: 0=top-left, 1=top-right, 2=bottom-left, 3=bottom-right
  const isRight = index % 2 === 1
  const isBottom = index >= 2
  return {
    x: isRight ? `calc(${rx} + 3px)` : '0px',
    y: isBottom ? `calc(${ry} + 3px)` : '0px',
    width: isRight ? `calc(100% - ${rx} - 3px)` : `calc(${rx} - 3px)`,
    height: isBottom ? `calc(100% - ${ry} - 3px)` : `calc(${ry} - 3px)`
  }
}

/* ---------------------------------------------------------------------------
 * Legacy-compatible helpers (kept intact for backwards compatibility & tests)
 * ------------------------------------------------------------------------- */

export function openSplitState(
  current: SplitViewState,
  primaryTabId: string | null,
  secondaryTabId: string
): SplitViewState {
  if (!secondaryTabId || secondaryTabId === primaryTabId) {
    return current
  }
  return withSplitTabs(current, [
    secondaryTabId,
    ...getSplitTabIds(current).filter(
      (id) => id !== current.secondaryTabId && id !== primaryTabId && id !== secondaryTabId
    )
  ])
}

export function closeSplitState(current: SplitViewState): SplitViewState {
  const rest = withSplitTabs(current, [])
  if (rest.groups) {
    const cleaned = { ...rest }
    delete cleaned.groups
    return cleaned
  }
  return rest
}

export function reconcileSplitState(
  current: SplitViewState,
  openTabIds: readonly string[],
  activeTabId: string | null
): SplitViewState {
  const valid = new Set(openTabIds)
  return withSplitTabs(
    current,
    getSplitTabIds(current).filter((id) => id !== activeTabId && valid.has(id))
  )
}

/** Primary plus at most three distinct secondary panes. */
export function getSplitTabIds(state: SplitViewState): string[] {
  return [
    ...new Set(
      [state.secondaryTabId, ...(state.extraTabIds ?? [])].filter((id): id is string => Boolean(id))
    )
  ].slice(0, 3)
}

function withSplitTabs(current: SplitViewState, raw: string[]): SplitViewState {
  const ids = [...new Set(raw.filter(Boolean))].slice(0, 3)
  const previous = getSplitTabIds(current)
  if (ids.length === previous.length && ids.every((id, i) => id === previous[i])) return current
  const rest = { ...current }
  delete rest.extraTabIds
  return {
    ...rest,
    secondaryTabId: ids[0] ?? null,
    ...(ids.length > 1 ? { extraTabIds: ids.slice(1) } : {})
  }
}

export function addSplitState(
  current: SplitViewState,
  primary: string | null,
  id: string
): SplitViewState {
  if (!primary || !id || primary === id) return current
  const ids = getSplitTabIds(current)
  if (ids.includes(id) || ids.length >= 3) return current
  return withSplitTabs(current, [...ids, id])
}

export function removeSplitState(current: SplitViewState, id: string): SplitViewState {
  return withSplitTabs(
    current,
    getSplitTabIds(current).filter((value) => value !== id)
  )
}

export function splitPaneGeometry(
  index: number,
  count: number
): { x: string; y: string; width: string; height: string } {
  // 3: full-height primary on left; 4: 2x2. Gaps are reserved outside native views.
  const right = index % 2 === 1 || (count === 3 && index > 0)
  const bottom = count === 3 ? index === 2 : index >= 2
  const fullHeight = count === 3 && index === 0
  return {
    x: right ? 'calc(50% + 3px)' : '0px',
    y: bottom ? 'calc(50% + 3px)' : '0px',
    width: 'calc(50% - 3px)',
    height: fullHeight ? '100%' : 'calc(50% - 3px)'
  }
}
