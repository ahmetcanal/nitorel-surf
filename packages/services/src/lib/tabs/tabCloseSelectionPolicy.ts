export interface CloseSelectionTab {
  id: string
  pinned: boolean
}

export interface CloseSelectionInput {
  /** Remaining tabs AFTER removing the closed tab, in strip order. */
  remainingTabs: readonly CloseSelectionTab[]
  /** Index the closed tab occupied in the full tabs list prior to removal. */
  closedIndex: number
  /** Active workspace ID (null if workspace filtering is unavailable). */
  activeWorkspaceId: string | null
  /** Resolves an unpinned tab's workspace ID. */
  getTabWorkspaceId: (tabId: string) => string
  /** Set of tab IDs currently hidden in the sidebar archive. */
  archivedTabIds?: ReadonlySet<string>
}

export interface CloseSelectionDecision {
  nextTabId: string | null
  openNewTabInWorkspace: boolean
}

/**
 * Selects the next active tab when closing the currently active tab.
 * Strictly stays inside the active workspace and never resurrects archived tabs
 * or jumps to another workspace's hidden tabs.
 */
export function selectNextActiveTabAfterClose(input: CloseSelectionInput): CloseSelectionDecision {
  const { remainingTabs, closedIndex, activeWorkspaceId, getTabWorkspaceId } = input
  const archived = input.archivedTabIds ?? new Set<string>()

  if (remainingTabs.length === 0) {
    return { nextTabId: null, openNewTabInWorkspace: true }
  }

  const isVisibleUnpinnedInWorkspace = (tab: CloseSelectionTab): boolean => {
    if (tab.pinned) return false
    if (archived.has(tab.id)) return false
    if (activeWorkspaceId === null) return true
    return getTabWorkspaceId(tab.id) === activeWorkspaceId
  }

  // Prefer the nearest visible unpinned neighbor at or after closedIndex in the same workspace.
  for (let i = Math.max(0, closedIndex); i < remainingTabs.length; i++) {
    const candidate = remainingTabs[i]
    if (candidate && isVisibleUnpinnedInWorkspace(candidate)) {
      return { nextTabId: candidate.id, openNewTabInWorkspace: false }
    }
  }

  // Otherwise pick the nearest visible unpinned neighbor before closedIndex in the same workspace.
  for (let i = Math.min(closedIndex - 1, remainingTabs.length - 1); i >= 0; i--) {
    const candidate = remainingTabs[i]
    if (candidate && isVisibleUnpinnedInWorkspace(candidate)) {
      return { nextTabId: candidate.id, openNewTabInWorkspace: false }
    }
  }

  // No unpinned visible tabs left in this workspace: fall back to a shared pinned tab
  // (which never switches workspaces) if one exists.
  const pinnedFallback = remainingTabs.find((tab) => tab.pinned)
  if (pinnedFallback) {
    return { nextTabId: pinnedFallback.id, openNewTabInWorkspace: false }
  }

  // Otherwise stay in the active workspace and open a fresh new tab instead of
  // jumping into another workspace or resurrecting an archived tab.
  return { nextTabId: null, openNewTabInWorkspace: true }
}

export interface TabVisibilityAuditInput {
  tabs: readonly CloseSelectionTab[]
  activeTabId: string | null
  activeWorkspaceId: string
  getTabWorkspaceId: (tabId: string) => string
  archivedTabIds?: ReadonlySet<string>
}

export interface TabVisibilityAuditResult {
  pinnedIds: string[]
  visibleUnpinnedIds: string[]
  archivedInWorkspaceIds: string[]
  otherWorkspaceIds: string[]
}

/**
 * Pure mirror of the sidebar/strip visibility partitioning so regression tests
 * can assert exact parity between main tab registry, workspace membership, and
 * visible list before and after tab close.
 */
export function partitionTabsForWorkspaceView(
  input: TabVisibilityAuditInput
): TabVisibilityAuditResult {
  const archived = input.archivedTabIds ?? new Set<string>()
  const pinnedIds: string[] = []
  const visibleUnpinnedIds: string[] = []
  const archivedInWorkspaceIds: string[] = []
  const otherWorkspaceIds: string[] = []

  for (const tab of input.tabs) {
    if (tab.pinned) {
      pinnedIds.push(tab.id)
      continue
    }
    if (input.getTabWorkspaceId(tab.id) !== input.activeWorkspaceId) {
      otherWorkspaceIds.push(tab.id)
      continue
    }
    if (archived.has(tab.id) && tab.id !== input.activeTabId) {
      archivedInWorkspaceIds.push(tab.id)
      continue
    }
    visibleUnpinnedIds.push(tab.id)
  }

  return { pinnedIds, visibleUnpinnedIds, archivedInWorkspaceIds, otherWorkspaceIds }
}
