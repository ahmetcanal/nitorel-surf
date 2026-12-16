import { app } from 'electron'
import { mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  validLockRecord,
  makeWorkspaceLock,
  verifyWorkspaceLock,
  type LockRecord
} from './workspaceLockPolicy'

const busy = new Set<string>()
const failures = new Map<string, { count: number; until: number }>()
function fileFor(id: string) {
  if (!/^ws-[a-z0-9-]{1,64}$/.test(id)) throw new Error('Invalid workspace')
  return join(app.getPath('userData'), 'workspace-locks', id + '.json')
}
function readLock(id: string): LockRecord | null {
  try {
    const record: unknown = JSON.parse(readFileSync(fileFor(id), 'utf8'))
    if (!validLockRecord(record)) throw new Error('Invalid lock record')
    return record
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error // corrupted or inaccessible data must fail closed
  }
}
export function workspaceLockStatus(id: string): 'locked' | 'unlocked' | 'error' {
  try {
    return readLock(id) ? 'locked' : 'unlocked'
  } catch {
    return 'error'
  }
}
export function workspaceLockBlocks(id: string): boolean {
  return busy.has(id) || workspaceLockStatus(id) !== 'unlocked'
}
export async function withWorkspaceLock<T>(
  id: string,
  action: () => Promise<T>,
  fallback: T
): Promise<T> {
  if (busy.has(id) || busy.size >= 2) return fallback
  busy.add(id)
  try {
    return await action()
  } catch {
    return fallback
  } finally {
    busy.delete(id)
  }
}
export async function authenticateWorkspace(id: string, password: unknown): Promise<boolean> {
  const record = readLock(id)
  if (!record) return true
  const previous = failures.get(id)
  if (previous && Date.now() < previous.until) return false
  if (await verifyWorkspaceLock(record, password)) {
    failures.delete(id)
    return true
  }
  const count = (previous?.count ?? 0) + 1
  failures.set(id, { count, until: Date.now() + Math.min(60_000, 1000 * 2 ** Math.min(count, 6)) })
  return false
}
export async function setWorkspaceLock(id: string, password: string): Promise<void> {
  const record = await makeWorkspaceLock(password)
  const target = fileFor(id)
  mkdirSync(join(app.getPath('userData'), 'workspace-locks'), { recursive: true, mode: 0o700 })
  const tmp = target + '.' + randomUUID() + '.tmp'
  try {
    writeFileSync(tmp, JSON.stringify(record), { mode: 0o600, flag: 'wx' })
    renameSync(tmp, target)
  } finally {
    try {
      unlinkSync(tmp)
    } catch {
      /* absent after rename */
    }
  }
}
export function removeWorkspaceLock(id: string): void {
  unlinkSync(fileFor(id))
  failures.delete(id)
}
