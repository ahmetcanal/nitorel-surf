import { fileURLToPath } from 'node:url'
import { isAbsolute } from 'node:path'
import { getDocumentKind } from './localDocumentFormats'

export function extractLocalDocumentPaths(argv: readonly string[]): string[] {
  const paths = new Set<string>()

  for (const arg of argv.slice(1)) {
    if (!arg || arg.startsWith('-')) continue

    try {
      const path = arg.startsWith('file:') ? fileURLToPath(arg) : arg

      if (!isAbsolute(path)) continue
      if (!getDocumentKind(path)) continue

      paths.add(path)

      if (paths.size >= 32) break
    } catch {
      continue
    }
  }

  return [...paths]
}
