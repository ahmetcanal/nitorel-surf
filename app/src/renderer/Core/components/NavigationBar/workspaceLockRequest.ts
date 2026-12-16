export type WorkspaceLockRequest = {
  id: string
  name: string
  mode: 'open' | 'reset' | 'manage'
  url?: string
}

type LockStatus = 'locked' | 'unlocked' | 'error'
type WorkspaceOpenOutcome = 'opened' | 'locked' | 'open-failed' | 'status-error'

// The authoritative main-process guards still decide whether a window can open.
// A false/failed open is not evidence of a password lock. Re-read only after
// failure to handle a lock that was set while the request was in flight.
export async function resolveWorkspaceOpen(
  readStatus: () => Promise<LockStatus>,
  open: () => Promise<boolean>
): Promise<WorkspaceOpenOutcome> {
  let status: LockStatus
  try {
    status = await readStatus()
  } catch {
    return 'status-error'
  }
  if (status === 'locked') return 'locked'
  if (status !== 'unlocked') return 'status-error'
  try {
    if (await open()) return 'opened'
  } catch {
    // No retry of the open operation: a rejected IPC result may be ambiguous.
  }
  try {
    status = await readStatus()
  } catch {
    return 'status-error'
  }
  if (status === 'locked') return 'locked'
  return status === 'unlocked' ? 'open-failed' : 'status-error'
}
