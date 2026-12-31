/**
 * Page extraction for the Marks web clipper (no Electron imports; tested by
 * scripts/test-nitorel-clip.mjs).
 *
 * Defuddle is loaded and run in two separate `executeJavaScriptInIsolatedWorld` calls. Electron
 * resolves a multi-source call with the value of the first source, so a single call with
 * `[load, extract]` returned the loader's result and the clip fell back to "link only" every time.
 * The isolated world keeps its globals between calls on the same page, so the second call sees
 * the `Defuddle` that the first one defined.
 */

import type { ClipData } from './nitorelClipFormat'
import { pickLang } from '../shared/lang.mjs'

export type IsolatedWorldScript = { code: string }
/** The shape of `WebContents.executeJavaScriptInIsolatedWorld`. */
export type IsolatedWorldRunner = (
  worldId: number,
  scripts: IsolatedWorldScript[],
  userGesture?: boolean
) => Promise<unknown>

/** Defines `Defuddle` in the isolated world once per page and reports whether it is there. */
export function defuddleLoaderScript(defuddleSource: string): string {
  return `(() => {\n  if (typeof Defuddle === 'undefined') {\n${defuddleSource}\n  }\n  return typeof Defuddle === 'function';\n})()`
}

export const CLIP_EXTRACT_SCRIPT = `(() => {
  const d = new Defuddle(document, { markdown: true, url: location.href }).parse();
  const s = (v) => (typeof v === 'string' ? v : '');
  return {
    url: location.href,
    title: s(d.title) || document.title,
    author: s(d.author),
    published: s(d.published),
    description: s(d.description),
    site: s(d.site),
    image: s(d.image),
    wordCount: Number(d.wordCount) || 0,
    content: s(d.content)
  };
})()`

const STRING_FIELDS = [
  'url',
  'title',
  'author',
  'published',
  'description',
  'site',
  'image',
  'content'
] as const

/** Keeps only the fields the clipper knows, as strings and a number, whatever the page returned. */
export function normalizeClip(value: unknown): ClipData | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  if (typeof raw.content !== 'string') return null
  const clip = { wordCount: Number(raw.wordCount) || 0 } as ClipData
  for (const key of STRING_FIELDS) clip[key] = typeof raw[key] === 'string' ? raw[key] : ''
  return clip
}

/** Loads Defuddle, then extracts the page, in two calls. Throws when either step fails. */
export async function runClipExtraction(
  run: IsolatedWorldRunner,
  worldId: number,
  defuddleSource: string
): Promise<ClipData> {
  const loaded = await run(worldId, [{ code: defuddleLoaderScript(defuddleSource) }], true)
  if (loaded !== true) throw new Error('defuddle_not_loaded')
  const clip = normalizeClip(await run(worldId, [{ code: CLIP_EXTRACT_SCRIPT }], true))
  if (!clip) throw new Error('defuddle_no_result')
  return clip
}

/** Shown when the page could not be read and only the title and link were saved. */
export const CLIP_CONTENT_MISSING_TEXT = 'Sayfa içeriği okunamadı, yalnız başlık ve link kaydedildi'

export function getClipContentMissingText(): string {
  return pickLang(
    CLIP_CONTENT_MISSING_TEXT,
    'Could not read page content; saved only the title and link'
  )
}
