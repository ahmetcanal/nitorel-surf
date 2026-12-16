import { fileURLToPath } from 'node:url'
import { isAbsolute, resolve } from 'node:path'
import { getDocumentKind } from './localDocumentFormats'

const URI_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/

export function extractLocalDocumentPaths(
  argv: readonly string[],
  workingDirectory?: string
): string[] {
  const paths = new Set<string>()
  const baseDir =
    typeof workingDirectory === 'string' && isAbsolute(workingDirectory)
      ? workingDirectory
      : undefined

  for (const arg of argv.slice(1)) {
    if (!arg || arg.startsWith('-')) continue

    try {
      let candidate: string
      if (arg.startsWith('file:')) {
        candidate = fileURLToPath(arg)
      } else if (URI_SCHEME_RE.test(arg)) {
        continue
      } else if (isAbsolute(arg)) {
        candidate = arg
      } else if (baseDir) {
        candidate = resolve(baseDir, arg)
      } else {
        continue
      }

      if (!isAbsolute(candidate)) continue
      if (!getDocumentKind(candidate)) continue

      paths.add(candidate)

      if (paths.size >= 32) break
    } catch {
      continue
    }
  }

  return [...paths]
}
