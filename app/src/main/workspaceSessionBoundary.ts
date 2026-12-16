export const LOCAL_DOCUMENT_PARTITION_PREFIX = 'nitorel-local-document-'

/** These partitions are owned by their dedicated main-process window managers.
 * Ordinary tab creation, overlays, guests and generic request interception must
 * not borrow them. Do not relax this when implementing native workspace tabs:
 * add a separately authorized, workspace-aware creation path instead.
 */
export function isDedicatedSessionPartition(value: unknown): boolean {
  if (typeof value !== 'string') return false
  const name = value.trim().toLowerCase()
  return (
    name.startsWith('persist:nitorel-workspace-') ||
    name === 'persist:nitorel-extension-lab' ||
    name.startsWith(LOCAL_DOCUMENT_PARTITION_PREFIX) ||
    name.startsWith('persist:' + LOCAL_DOCUMENT_PARTITION_PREFIX)
  )
}

export function assertOrdinarySessionPartition(value: unknown): void {
  if (isDedicatedSessionPartition(value))
    throw new Error('Dedicated session requires its owning manager')
}
