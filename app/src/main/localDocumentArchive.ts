import { BlobReader, ZipReader, Uint8ArrayWriter } from '@zip.js/zip.js'

const MAX_ENTRIES = 10000
const MAX_ENTRY_BYTES = 16 * 1024 * 1024
const MAX_TOTAL_BYTES = 128 * 1024 * 1024

export async function readDocumentArchive(data: Uint8Array): Promise<Map<string, Uint8Array>> {
  const reader = new ZipReader(new BlobReader(new Blob([Uint8Array.from(data)])))

  const result = new Map<string, Uint8Array>()
  let totalBytes = 0

  try {
    const entries = await reader.getEntries()

    if (entries.length > MAX_ENTRIES) {
      throw new Error('Archive entry limit exceeded')
    }

    for (const entry of entries) {
      if (entry.directory) continue

      const name = entry.filename

      if (
        name.startsWith('/') ||
        name.includes('\\') ||
        name.includes('\0') ||
        name.includes(':') ||
        name.split('/').includes('..')
      ) {
        throw new Error('Unsafe archive entry')
      }

      if (result.has(name)) {
        throw new Error('Duplicate archive entry')
      }

      if (entry.encrypted || entry.uncompressedSize > MAX_ENTRY_BYTES) {
        throw new Error('Unsupported archive entry')
      }

      totalBytes += entry.uncompressedSize

      if (totalBytes > MAX_TOTAL_BYTES) {
        throw new Error('Archive size limit exceeded')
      }

      if (!entry.getData) continue

      const content = await entry.getData(new Uint8ArrayWriter(), { checkSignature: true })

      if (content.length !== entry.uncompressedSize || content.length > MAX_ENTRY_BYTES) {
        throw new Error('Invalid archive entry size')
      }

      result.set(name, content)
    }

    return result
  } finally {
    await reader.close()
  }
}

export function readArchiveText(archive: Map<string, Uint8Array>, filename: string): string {
  const data = archive.get(filename)

  if (!data) {
    throw new Error(`Missing document entry: ${filename}`)
  }

  return new TextDecoder('utf-8').decode(data)
}
