// A baseline is established only after explicit consent and a matching local/remote snapshot.
export type SyncBaseline = { accountId: string; etag: string; body: string }
export type RemoteRevision = { status: number; etag: string | null }
export type SyncDecision = 'unchanged' | 'upload' | 'pause' | 'retry'
export function decideAutoSync(
  base: SyncBaseline,
  accountId: string | null,
  local: string,
  remote: RemoteRevision
): SyncDecision {
  if (accountId !== base.accountId) return 'pause'
  if (remote.status === 404 || [401, 402, 403, 412].includes(remote.status)) return 'pause'
  if (remote.status !== 200) return 'retry'
  if (!remote.etag || remote.etag !== base.etag) return 'pause'
  return local === base.body ? 'unchanged' : 'upload'
}
