import { open, realpath } from 'node:fs/promises'
import { basename, isAbsolute } from 'node:path'
import { constants } from 'node:fs'
import { getDocumentKind, type DocumentKind } from './localDocumentFormats'

const MAX_DOCUMENT_BYTES = 100 * 1024 * 1024

export type LocalDocumentFile = {
  name: string
  kind: DocumentKind
  size: number
  data: Buffer
}

export async function readLocalDocument(filePath: string): Promise<LocalDocumentFile> {
  if (!isAbsolute(filePath)) {
    throw new Error('Absolute file path required')
  }

  const kind = getDocumentKind(filePath)

  if (!kind) {
    throw new Error('Unsupported document format')
  }

  const resolved = await realpath(filePath)

  const handle = await open(
    resolved,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  )

  try {
    const stat = await handle.stat()

    if (!stat.isFile()) {
      throw new Error('Not a regular file')
    }

    if (stat.size > MAX_DOCUMENT_BYTES) {
      throw new Error('Document exceeds 100 MB limit')
    }

    const buffer = Buffer.alloc(stat.size)
    let offset = 0

    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset)

      if (!bytesRead) break
      offset += bytesRead
    }

    return {
      name: basename(filePath),
      kind,
      size: offset,
      data: buffer.subarray(0, offset)
    }
  } finally {
    await handle.close()
  }
}
