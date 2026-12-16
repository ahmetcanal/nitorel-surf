import { randomUUID } from 'node:crypto'
import { isAbsolute } from 'node:path'
import { getDocumentKind } from './localDocumentFormats'

const pending = new Map<
  string,
  {
    path: string
    expiresAt: number
  }
>()

const PREFIX = 'nitorel-document://open/'
const TTL = 60_000
const MAX_PENDING = 64

export function registerDocument(path: string): string {
  if (!isAbsolute(path) || !getDocumentKind(path)) {
    throw new Error('Unsupported local document')
  }

  for (const [id, entry] of pending) {
    if (entry.expiresAt <= Date.now()) pending.delete(id)
  }

  if (pending.size >= MAX_PENDING) {
    throw new Error('Too many pending documents')
  }

  const id = randomUUID()

  pending.set(id, {
    path,
    expiresAt: Date.now() + TTL
  })

  return PREFIX + id
}

export function isLocalDocumentRequest(url: string): boolean {
  return /^nitorel-document:\/\/open\/[a-f0-9-]{36}$/.test(url)
}

export function consumeDocument(url: string): string | undefined {
  if (!isLocalDocumentRequest(url)) return undefined

  const id = url.slice(PREFIX.length)
  const entry = pending.get(id)

  pending.delete(id)

  if (!entry || entry.expiresAt <= Date.now()) {
    return undefined
  }

  return entry.path
}
