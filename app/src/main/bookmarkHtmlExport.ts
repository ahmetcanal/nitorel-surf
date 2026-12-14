import type { SurfCollectionsSnapshot } from './surfCollectionsPolicy'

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
  const lines: string[] = [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<!-- This is an automatically generated file exported by Nitorel Surf. -->',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Nitorel Surf Yer İmleri</TITLE>',
    '<H1>Nitorel Surf Yer İmleri</H1>',
    '<DL><p>'
  ]

  const folders = [...snapshot.folders].sort((a, b) => a.order - b.order)
  const linksByFolder = new Map<string, typeof snapshot.links>()
  for (const link of snapshot.links) {
    const list = linksByFolder.get(link.folderId) ?? []
    list.push(link)
    linksByFolder.set(link.folderId, list)
  }

  for (const folder of folders) {
    const folderLinks = (linksByFolder.get(folder.id) ?? []).sort((a, b) => a.order - b.order)
    const addDate = toUnixSeconds(folder.createdAt, nowSec)
    const modDate = toUnixSeconds(folder.updatedAt, addDate)
    lines.push(
      `    <DT><H3 ADD_DATE="${addDate}" LAST_MODIFIED="${modDate}">${escapeBookmarkHtml(folder.name)}</H3>`
    )
    lines.push('    <DL><p>')
    for (const link of folderLinks) {
      const linkAddDate = toUnixSeconds(link.createdAt, addDate)
      const safeHref = escapeBookmarkHtml(link.url)
      const safeTitle = escapeBookmarkHtml(link.title || link.url)
      lines.push(`        <DT><A HREF="${safeHref}" ADD_DATE="${linkAddDate}">${safeTitle}</A>`)
    }
    lines.push('    </DL><p>')
  }

  lines.push('</DL><p>')
  return lines.join('\n') + '\n'
}
