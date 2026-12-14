import type {
  SurfCollectionsMutation,
  SurfCollectionsMutationResult,
  SurfCollectionsSnapshot
} from './surfCollectionsPolicy'

export interface ParsedBookmarkLink {
  url: string
  title: string
}

export interface ParsedBookmarkFolder {
  name: string
  links: ParsedBookmarkLink[]
  children: ParsedBookmarkFolder[]
}

export interface BookmarkImportSummary {
  snapshot: SurfCollectionsSnapshot
  foldersCreated: number
  linksAdded: number
  duplicatesSkipped: number
}

const MAX_IMPORT_BYTES = 10 * 1024 * 1024 // 10 MB
const MAX_IMPORT_LINKS = 5000
const MAX_FOLDER_DEPTH = 5
const DEFAULT_IMPORT_FOLDER_NAME = 'İçe Aktarılan Yer İmleri'

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' '
}

function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z]{2,8});/gi, (match, body: string) => {
    const lower = body.toLowerCase()
    if (lower.startsWith('#x')) {
      const code = Number.parseInt(lower.slice(2), 16)
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match
    }
    if (lower.startsWith('#')) {
      const code = Number.parseInt(lower.slice(1), 10)
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match
    }
    return NAMED_HTML_ENTITIES[lower] ?? match
  })
}

function stripHtmlTags(input: string): string {
  let out = ''
  let inTag = false
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]
    if (ch === '<') {
      inTag = true
    } else if (ch === '>') {
      inTag = false
    } else if (!inTag) {
      out += ch
    }
  }
  return out
}

function extractHrefAttribute(tagAttrs: string): string | null {
  const lower = tagAttrs.toLowerCase()
  let idx = lower.indexOf('href=')
  while (idx !== -1) {
    const before = idx === 0 ? ' ' : lower[idx - 1]
    if (before === ' ' || before === '\t' || before === '\n' || before === '\r') {
      let pos = idx + 5
      while (pos < tagAttrs.length && /\s/.test(tagAttrs[pos])) pos++
      if (pos >= tagAttrs.length) return null
      const quote = tagAttrs[pos]
      if (quote === '"' || quote === "'") {
        const end = tagAttrs.indexOf(quote, pos + 1)
        if (end === -1) return null
        return decodeHtmlEntities(tagAttrs.slice(pos + 1, end)).trim()
      }
      let end = pos
      while (end < tagAttrs.length && !/[\s>]/.test(tagAttrs[end])) end++
      return decodeHtmlEntities(tagAttrs.slice(pos, end)).trim()
    }
    idx = lower.indexOf('href=', idx + 5)
  }
  return null
}

/**
 * Linear-time, ReDoS-safe parser for standard Netscape bookmark HTML files
 * exported by Chrome, Brave, Firefox, Edge, Safari, Vivaldi, and Arc.
 */
export function parseBookmarksHtml(
  html: string,
  normalizeUrl: (raw: string) => string | null
): ParsedBookmarkFolder {
  if (typeof html !== 'string' || html.length === 0) {
    return { name: DEFAULT_IMPORT_FOLDER_NAME, links: [], children: [] }
  }
  const source = html.length > MAX_IMPORT_BYTES ? html.slice(0, MAX_IMPORT_BYTES) : html
  const root: ParsedBookmarkFolder = {
    name: DEFAULT_IMPORT_FOLDER_NAME,
    links: [],
    children: []
  }

  const stack: ParsedBookmarkFolder[] = [root]
  let pendingFolder: ParsedBookmarkFolder | null = null
  let totalLinks = 0
  let cursor = 0

  while (cursor < source.length) {
    const open = source.indexOf('<', cursor)
    if (open === -1) break
    const close = source.indexOf('>', open + 1)
    if (close === -1) break

    const rawTag = source.slice(open + 1, close).trim()
    cursor = close + 1
    if (!rawTag || rawTag.startsWith('!')) continue

    const isClosing = rawTag.startsWith('/')
    const tagBody = isClosing ? rawTag.slice(1).trim() : rawTag
    const spaceIdx = tagBody.search(/\s/)
    const tagName = (spaceIdx === -1 ? tagBody : tagBody.slice(0, spaceIdx)).toLowerCase()
    const tagAttrs = spaceIdx === -1 ? '' : tagBody.slice(spaceIdx + 1)

    if (!isClosing && tagName === 'h3') {
      const endTag = source.toLowerCase().indexOf('</h3>', cursor)
      if (endTag === -1) continue
      const rawTitle = source.slice(cursor, endTag)
      cursor = endTag + 5
      const cleanName = decodeHtmlEntities(stripHtmlTags(rawTitle)).replace(/\s+/g, ' ').trim()
      if (cleanName) {
        pendingFolder = {
          name: cleanName.slice(0, 80),
          links: [],
          children: []
        }
      }
      continue
    }

    if (!isClosing && tagName === 'dl') {
      if (pendingFolder) {
        if (stack.length <= MAX_FOLDER_DEPTH) {
          stack[stack.length - 1].children.push(pendingFolder)
          stack.push(pendingFolder)
        } else {
          // Flatten deep folders into the current deepest allowed parent
          stack.push(stack[stack.length - 1])
        }
        pendingFolder = null
      } else {
        stack.push(stack[stack.length - 1])
      }
      continue
    }

    if (isClosing && tagName === 'dl') {
      if (stack.length > 1) {
        stack.pop()
      }
      pendingFolder = null
      continue
    }

    if (!isClosing && tagName === 'a') {
      if (totalLinks >= MAX_IMPORT_LINKS) continue
      const endTag = source.toLowerCase().indexOf('</a>', cursor)
      if (endTag === -1) continue
      const rawTitle = source.slice(cursor, endTag)
      cursor = endTag + 4

      const href = extractHrefAttribute(tagAttrs)
      if (!href) continue
      const normalized = normalizeUrl(href)
      if (!normalized) continue

      const title = decodeHtmlEntities(stripHtmlTags(rawTitle)).replace(/\s+/g, ' ').trim()
      stack[stack.length - 1].links.push({
        url: normalized,
        title: title.slice(0, 200) || normalized
      })
      totalLinks += 1
    }
  }

  return root
}

function hasAnyLinks(folder: ParsedBookmarkFolder): boolean {
  if (folder.links.length > 0) return true
  return folder.children.some(hasAnyLinks)
}

/**
 * Imports a parsed bookmark tree into a SurfCollectionsSnapshot using the same
 * validation and deduplication policy as normal collection edits.
 */
export function applyBookmarkImport(
  initial: SurfCollectionsSnapshot,
  root: ParsedBookmarkFolder,
  applyMutation: (
    snapshot: SurfCollectionsSnapshot,
    mutation: SurfCollectionsMutation
  ) => SurfCollectionsMutationResult
): BookmarkImportSummary {
  let snapshot = initial
  let foldersCreated = 0
  let linksAdded = 0
  let duplicatesSkipped = 0

  const findOrCreateFolder = (name: string, parentId: string | null): string | null => {
    const existing = snapshot.collections.find(
      (c) => c.parentId === parentId && c.name.toLowerCase() === name.toLowerCase()
    )
    if (existing) return existing.id

    const res = applyMutation(snapshot, {
      type: 'create-collection',
      name,
      parentId
    })
    if (!res.ok || !res.collectionId) return null
    snapshot = res.snapshot
    foldersCreated += 1
    return res.collectionId
  }

  const importFolder = (folder: ParsedBookmarkFolder, parentId: string | null) => {
    if (!hasAnyLinks(folder)) return
    const folderId = findOrCreateFolder(folder.name, parentId)
    if (!folderId) return

    if (folder.links.length > 0) {
      const res = applyMutation(snapshot, {
        type: 'add-links',
        collectionId: folderId,
        links: folder.links
      })
      if (res.ok) {
        snapshot = res.snapshot
        linksAdded += res.addedCount ?? 0
        duplicatesSkipped += res.duplicateCount ?? 0
      }
    }

    for (const child of folder.children) {
      importFolder(child, folderId)
    }
  }

  // If root has direct links, place them under DEFAULT_IMPORT_FOLDER_NAME;
  // top-level exported folders become top-level collections directly.
  if (root.links.length > 0) {
    const rootId = findOrCreateFolder(root.name, null)
    if (rootId) {
      const res = applyMutation(snapshot, {
        type: 'add-links',
        collectionId: rootId,
        links: root.links
      })
      if (res.ok) {
        snapshot = res.snapshot
        linksAdded += res.addedCount ?? 0
        duplicatesSkipped += res.duplicateCount ?? 0
      }
    }
  }

  for (const child of root.children) {
    importFolder(child, null)
  }

  return {
    snapshot,
    foldersCreated,
    linksAdded,
    duplicatesSkipped
  }
}
