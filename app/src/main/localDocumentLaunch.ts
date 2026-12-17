import { fileURLToPath } from 'node:url'
import { posix, win32 } from 'node:path'
import { getDocumentKind } from './localDocumentFormats'

const URI_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]+:/
const WINDOWS_DRIVE_RE = /^[a-zA-Z]:[\\/]/
const WINDOWS_UNC_RE = /^\\\\[^\\]+\\[^\\]+/

function isWindowsAbsolutePath(value: string): boolean {
  return WINDOWS_DRIVE_RE.test(value) || WINDOWS_UNC_RE.test(value)
}

function parseFileUri(raw: string, isWin: boolean): string {
  if (!isWin) return fileURLToPath(raw)
  const parsed = new URL(raw)
  if (parsed.protocol !== 'file:') throw new Error('Not a file URL')
  if (parsed.hostname && parsed.hostname.toLowerCase() !== 'localhost') {
    const uncPath = decodeURIComponent(parsed.pathname).replace(/\//g, '\\')
    return `\\\\${parsed.hostname}${uncPath}`
  }
  const decoded = decodeURIComponent(parsed.pathname)
  if (/^\/[a-zA-Z]:\//.test(decoded)) {
    return decoded.slice(1).replace(/\//g, '\\')
  }
  return fileURLToPath(raw)
}

export function extractLocalDocumentPaths(
  argv: readonly string[],
  workingDirectory?: string,
  platform: NodeJS.Platform = process.platform
): string[] {
  const isWin = platform === 'win32'
  const pathLib = isWin ? win32 : posix
  const isAbs = (value: string): boolean =>
    isWin ? isWindowsAbsolutePath(value) || pathLib.isAbsolute(value) : pathLib.isAbsolute(value)

  const paths = new Set<string>()
  const baseDir =
    typeof workingDirectory === 'string' && isAbs(workingDirectory) ? workingDirectory : undefined

  for (const arg of argv.slice(1)) {
    if (!arg || arg.startsWith('-')) continue

    try {
      let candidate: string
      if (arg.startsWith('file:')) {
        candidate = parseFileUri(arg, isWin)
      } else if (isWin && isWindowsAbsolutePath(arg)) {
        candidate = pathLib.normalize(arg)
      } else if (URI_SCHEME_RE.test(arg)) {
        continue
      } else if (isAbs(arg)) {
        candidate = arg
      } else if (baseDir) {
        candidate = pathLib.resolve(baseDir, arg)
      } else {
        continue
      }

      if (!isAbs(candidate)) continue
      if (!getDocumentKind(candidate)) continue

      paths.add(candidate)

      if (paths.size >= 32) break
    } catch {
      continue
    }
  }

  return [...paths]
}
