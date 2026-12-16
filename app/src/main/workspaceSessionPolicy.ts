export type WorkspaceSession = { id: string; name: string }

export function parseWorkspaceSession(value: unknown): WorkspaceSession | null {
  if (!value || typeof value !== 'object') return null
  const { id, name } = value as Record<string, unknown>
  if (typeof id !== 'string' || !/^ws-[a-z0-9-]{1,64}$/.test(id)) return null
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 32 ||
    [...name].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127)
  )
    return null
  return { id, name: name.trim() }
}

export function workspaceSessionPartition(id: string): string {
  if (!/^ws-[a-z0-9-]{1,64}$/.test(id)) throw new Error('Invalid workspace ID')
  return `persist:nitorel-workspace-${id}`
}

export function isWorkspaceWebUrl(raw: unknown): boolean {
  if (typeof raw !== 'string' || raw.length > 8192) return false
  try {
    const u = new URL(raw)
    return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password
  } catch {
    return false
  }
}
