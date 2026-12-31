import type { SurfCollectionsSnapshot } from './surfCollectionsPolicy'
import { pickLang } from '../shared/lang.mjs'

const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}

/** Single-pass HTML escaper for Netscape Bookmark export. */
export function escapeBookmarkHtml(value: string): string {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch] ?? ch)
}

function toUnixSeconds(isoOrDate: string | undefined, fallbackSec: number): number {
  if (!isoOrDate) return fallbackSec
  const ms = Date.parse(isoOrDate)
  if (!Number.isFinite(ms) || ms <= 0) return fallbackSec
  return Math.floor(ms / 1000)
}

/**
 * Exports Nitorel Surf collections as a Chrome / Brave / Firefox compatible
 * NETSCAPE-Bookmark-file-1 HTML document. Pure module (no Electron imports).
 */
export function exportBookmarksHtml(
  snapshot: SurfCollectionsSnapshot,
  nowSec = Math.floor(Date.now() / 1000)
): string {
  const bookmarksHeading = pickLang('Nitorel Surf Yer İmleri', 'Nitorel Surf Bookmarks')
  const lines: string[] = [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<!-- This is an automatically generated file exported by Nitorel Surf. -->',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    `<TITLE>${bookmarksHeading}</TITLE>`,
    `<H1>${bookmarksHeading}</H1>`,
    '<DL><p>'
  ]

  const children = new Map<string | null, typeof snapshot.collections>()
  const linksByFolder = new Map<string | null, typeof snapshot.items>()
  for (const folder of snapshot.collections) {
    const list = children.get(folder.parentId) ?? []
    list.push(folder)
    children.set(folder.parentId, list)
  }
  for (const link of snapshot.items) {
    const key = link.collectionId ?? null
    const list = linksByFolder.get(key) ?? []
    list.push(link)
    linksByFolder.set(key, list)
  }
  for (const link of linksByFolder.get(null) ?? []) {
    const linkAddDate = toUnixSeconds(link.addedAt, nowSec)
    const safeHref = escapeBookmarkHtml(link.url)
    const safeTitle = escapeBookmarkHtml(link.title || link.url)
    lines.push(`    <DT><A HREF="${safeHref}" ADD_DATE="${linkAddDate}">${safeTitle}</A>`)
  }
  const visited = new Set<string>()
  // Iterative traversal avoids stack overflow for deeply nested user collections.
  const stack: Array<{ folder: (typeof snapshot.collections)[number]; close: boolean }> = []
  for (const folder of [...(children.get(null) ?? [])].reverse())
    stack.push({ folder, close: false })
  while (stack.length) {
    const { folder, close } = stack.pop()!
    if (close) {
      lines.push('    </DL><p>')
      continue
    }
    if (visited.has(folder.id)) continue
    visited.add(folder.id)
    const addDate = toUnixSeconds(folder.createdAt, nowSec)
    lines.push(
      `    <DT><H3 ADD_DATE="${addDate}" LAST_MODIFIED="${addDate}">${escapeBookmarkHtml(folder.name)}</H3>`
    )
    lines.push('    <DL><p>')
    for (const link of linksByFolder.get(folder.id) ?? []) {
      const linkAddDate = toUnixSeconds(link.addedAt, addDate)
      const safeHref = escapeBookmarkHtml(link.url)
      const safeTitle = escapeBookmarkHtml(link.title || link.url)
      lines.push(`        <DT><A HREF="${safeHref}" ADD_DATE="${linkAddDate}">${safeTitle}</A>`)
    }
    stack.push({ folder, close: true })
    for (const child of [...(children.get(folder.id) ?? [])].reverse())
      stack.push({ folder: child, close: false })
  }

  lines.push('</DL><p>')
  return lines.join('\n') + '\n'
}
