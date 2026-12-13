import path from 'node:path'
import { copyFile, lstat, realpath, rename, unlink } from 'node:fs/promises'

export type DownloadTerminalState = 'interrupted' | 'completed' | 'cancelled'

export type FileMoveOps = {
  rename: (src: string, dest: string) => Promise<void>
  copyFile: (src: string, dest: string) => Promise<void>
  unlink: (filePath: string) => Promise<void>
}

const defaultFileMoveOps: FileMoveOps = { rename, copyFile, unlink }

/** Move a completed temp file across filesystems (e.g. tmpfs /tmp -> /home). */
export async function moveFileAcrossDevices(
  src: string,
  dest: string,
  ops: FileMoveOps = defaultFileMoveOps
): Promise<void> {
  try {
    await ops.rename(src, dest)
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code !== 'EXDEV') {
      throw error
    }
    await ops.copyFile(src, dest)
    await ops.unlink(src)
  }
}

export type DownloadCompletionHooks = {
  resume: () => void
  cancel: () => void
  cleanupListener: () => void
  finalize: (state: DownloadTerminalState) => Promise<void>
}

/** Coordinates Electron's download `done` event with async destination resolution
 * (renderer IPC + native save dialog) so fast/cached downloads that complete
 * before a destination is chosen are promoted once the destination resolves.
 */
export function createDownloadCompletionController(hooks: DownloadCompletionHooks) {
  let destinationState: 'pending' | 'resolved' | 'rejected' = 'pending'
  let pendingCompleted = false
  let finalized = false

  const finalizeOnce = async (state: DownloadTerminalState) => {
    if (finalized) return
    finalized = true
    hooks.cleanupListener()
    await hooks.finalize(state)
  }

  return {
    async onDestinationResolved() {
      if (finalized || destinationState !== 'pending') return
      destinationState = 'resolved'
      if (pendingCompleted) {
        await finalizeOnce('completed')
      } else {
        hooks.resume()
      }
    },

    async onDestinationRejected() {
      if (finalized || destinationState !== 'pending') return
      destinationState = 'rejected'
      if (pendingCompleted) {
        await finalizeOnce('cancelled')
      } else {
        hooks.cancel()
      }
    },

    async onDownloadDone(state: DownloadTerminalState) {
      if (finalized) return
      if (state === 'completed' && destinationState === 'pending') {
        pendingCompleted = true
        return
      }
      if (state === 'completed' && destinationState === 'rejected') {
        await finalizeOnce('cancelled')
        return
      }
      await finalizeOnce(state)
    }
  }
}

/** Filename is metadata, not a path. Reject both platform separator styles. */
export function isSafeDownloadName(name: unknown): name is string {
  return typeof name === 'string' && name.length > 0 && name !== '.' && name !== '..' &&
    !/[\\/\u0000-\u001f\u007f:]/.test(name) && !/[. ]$/.test(name)
}

/** Renderer-supplied destinations are confined to the resource directory.
 * User-selected external paths must instead come from the native save dialog.
 * This is not protection against a malicious local user racing filesystem changes.
 */
export async function isResourceDownloadDestination(base: string, target: string): Promise<boolean> {
  try {
    if (!path.isAbsolute(target)) return false
    const root = await realpath(base)
    const relative = path.relative(path.resolve(base), path.resolve(target))
    if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) return false
    const parent = await realpath(path.dirname(target))
    const canonicalRelative = path.relative(root, parent)
    if (canonicalRelative === '..' || canonicalRelative.startsWith('..' + path.sep) || path.isAbsolute(canonicalRelative)) return false
    try {
      const info = await lstat(target)
      return info.isFile() && !info.isSymbolicLink()
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'ENOENT'
    }
  } catch {
    return false
  }
}
