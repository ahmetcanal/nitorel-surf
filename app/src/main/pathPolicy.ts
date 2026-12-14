import path from 'node:path'
import { realpath, stat } from 'node:fs/promises'

/** Path containment must compare components, not string prefixes. */
export function isPathSafe(basePath: string, filePath: string): boolean {
  const base = path.resolve(basePath)
  const relative = path.relative(base, path.resolve(base, filePath))
  return relative === '' || (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative))
}

/** Validate existing files on disk, including symbolic links. Returns canonical path. */
export async function resolveContainedFile(basePath: string, filePath: string): Promise<string | null> {
  if (!isPathSafe(basePath, filePath)) return null
  try {
    const base = await realpath(basePath)
    const target = await realpath(path.resolve(basePath, filePath))
    if (!isPathSafe(base, target) || !(await stat(target)).isFile()) return null
    return target
  } catch (error) {
    // Missing paths are an expected "not contained" answer. Anything else
    // (EACCES, ELOOP, EIO...) is a real failure and must not look like "missing".
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ENOTDIR') return null
    throw error
  }
}
