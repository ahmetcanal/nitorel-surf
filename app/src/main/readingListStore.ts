import { app, BrowserWindow, Notification, type WebContents } from 'electron'
import { pickLang } from '@deta/utils/i18n'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import defuddleSource from './vendor/defuddle.full.js?raw'
import { appIcon } from './appIcon'
import {
  escapeReaderText,
  estimateReadingMinutes,
  READER_ALLOWED_TAGS,
  READER_DROP_WITH_CONTENT_TAGS
} from './readerSanitize'
import {
  buildExcerptFromText,
  MAX_READING_LIST_ITEMS,
  normalizeReadingUrl,
  type ReadingListArticle,
  type ReadingListEntryMeta
} from './readingListPolicy'

const READING_DIR = 'reading-list'
const INDEX_FILE = 'index.json'
// Each feature has its own isolated world; 1103 is the page summarizer's.
const EXTRACT_WORLD_ID = 1105

let writeQueue: Promise<unknown> = Promise.resolve()

function getReadingDir(): string {
  return path.join(app.getPath('userData'), READING_DIR)
}

function getIndexPath(): string {
  return path.join(getReadingDir(), INDEX_FILE)
}

function getArticlePath(id: string): string | null {
  if (!/^[a-z0-9-]+$/i.test(id)) return null
  return path.join(getReadingDir(), `${id}.json`)
}

async function readIndex(): Promise<ReadingListEntryMeta[]> {
  try {
    const raw = await fs.readFile(getIndexPath(), 'utf-8')
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) return parsed as ReadingListEntryMeta[]
  } catch {
    // first run
  }
  return []
}

async function writeIndex(items: ReadingListEntryMeta[]): Promise<void> {
  const dir = getReadingDir()
  await fs.mkdir(dir, { recursive: true })
  const target = getIndexPath()
  const tmp = `${target}.${process.pid}.${Date.now()}.tmp`
  await fs.writeFile(tmp, JSON.stringify(items, null, 2), 'utf-8')
  await fs.rename(tmp, target)
}

export async function listReadingList(): Promise<ReadingListEntryMeta[]> {
  const items = await readIndex()
  return [...items].sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt))
}

export interface ReadingListFullTextMatch {
  id: string
  url: string
  title: string
  site: string
  readMinutes: number
  savedAt: string
  read: boolean
  snippet: string
  matchedBody: boolean
}

/**
 * Full-text offline search across all saved Reading List snapshots (title, site,
 * excerpt, and full article Markdown body). Bounded to 10 results with a clean snippet.
 */
export async function searchReadingListFullText(
  rawQuery: string
): Promise<ReadingListFullTextMatch[]> {
  const query = (rawQuery || '').trim().toLocaleLowerCase('tr')
  if (!query) return []
  const tokens = query.split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return []

  const items = await listReadingList()
  const matches: ReadingListFullTextMatch[] = []

  for (const item of items) {
    const metaHay = `${item.title} ${item.site} ${item.excerpt} ${item.url}`.toLocaleLowerCase('tr')
    const metaHit = tokens.every((tok) => metaHay.includes(tok))
    let snippet = item.excerpt
    let matchedBody = false

    if (!metaHit) {
      const article = await getReadingListArticle(item.id)
      const body = (article?.markdown || '').replace(/\s+/g, ' ').trim()
      if (!body) continue
      const bodyLower = body.toLocaleLowerCase('tr')
      if (!tokens.every((tok) => bodyLower.includes(tok) || metaHay.includes(tok))) continue
      matchedBody = true
      const firstIdx = bodyLower.indexOf(tokens[0])
      if (firstIdx >= 0) {
        const start = Math.max(0, firstIdx - 48)
        const end = Math.min(body.length, firstIdx + 120)
        snippet = `${start > 0 ? '…' : ''}${body.slice(start, end).trim()}${end < body.length ? '…' : ''}`
      }
    }

    matches.push({
      id: item.id,
      url: item.url,
      title: item.title,
      site: item.site,
      readMinutes: item.readMinutes,
      savedAt: item.savedAt,
      read: item.read,
      snippet,
      matchedBody
    })
    if (matches.length >= 10) break
  }

  return matches
}

export async function getReadingListArticle(id: string): Promise<ReadingListArticle | null> {
  const filePath = getArticlePath(id)
  if (!filePath) return null
  try {
    const raw = await fs.readFile(filePath, 'utf-8')
    return JSON.parse(raw) as ReadingListArticle
  } catch {
    return null
  }
}

export async function toggleReadingListRead(id: string): Promise<ReadingListEntryMeta[]> {
  const task = writeQueue.then(async () => {
    const items = await readIndex()
    const next = items.map((item) => (item.id === id ? { ...item, read: !item.read } : item))
    await writeIndex(next)
    return next.sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt))
  })
  writeQueue = task.catch(() => {})
  return task
}

export async function deleteReadingListItem(id: string): Promise<ReadingListEntryMeta[]> {
  const task = writeQueue.then(async () => {
    const items = await readIndex()
    const next = items.filter((item) => item.id !== id)
    await writeIndex(next)
    const filePath = getArticlePath(id)
    if (filePath) {
      await fs.unlink(filePath).catch(() => {})
    }
    return next.sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt))
  })
  writeQueue = task.catch(() => {})
  return task
}

export async function saveActivePageToReadingList(
  contents: WebContents
): Promise<ReadingListEntryMeta | null> {
  if (!contents || contents.isDestroyed()) return null
  const normalizedUrl = normalizeReadingUrl(contents.getURL())
  if (!normalizedUrl) return null

  const allowedJson = JSON.stringify(READER_ALLOWED_TAGS)
  const dropJson = JSON.stringify(READER_DROP_WITH_CONTENT_TAGS)

  const script = `(() => {
    if (typeof globalThis.Defuddle !== 'function') {
      ${defuddleSource}
    }
    const DefuddleCtor = globalThis.Defuddle;
    if (typeof DefuddleCtor !== 'function') return null;

    const parsed = new DefuddleCtor(document, { url: location.href }).parse();
    const rawHtml = (parsed && typeof parsed.content === 'string') ? parsed.content.trim() : '';
    if (!rawHtml) return null;

    const ALLOWED = new Set(${allowedJson});
    const DROP = new Set(${dropJson});
    const isSafeUrl = (raw, allowDataImage) => {
      if (typeof raw !== 'string') return false;
      const t = raw.trim();
      if (!t) return false;
      if (t.startsWith('#') || t.startsWith('/')) return true;
      if (allowDataImage && /^data:image\\/(png|jpeg|jpg|webp|gif);base64,/i.test(t)) return true;
      try {
        const u = new URL(t, location.href);
        return u.protocol === 'https:' || u.protocol === 'http:';
      } catch {
        return false;
      }
    };

    const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
    const cleanNode = (node) => {
      if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.textContent || '');
      if (node.nodeType !== Node.ELEMENT_NODE) return null;
      const tag = node.tagName.toLowerCase();
      if (DROP.has(tag)) return null;
      if (!ALLOWED.has(tag)) {
        const frag = document.createDocumentFragment();
        for (const child of Array.from(node.childNodes)) {
          const c = cleanNode(child);
          if (c) frag.appendChild(c);
        }
        return frag;
      }
      const el = document.createElement(tag);
      if (tag === 'a') {
        const href = node.getAttribute('href');
        if (isSafeUrl(href, false)) {
          el.setAttribute('href', new URL(href, location.href).toString());
          el.setAttribute('target', '_blank');
          el.setAttribute('rel', 'noopener noreferrer');
        }
      } else if (tag === 'img') {
        const src = node.getAttribute('src');
        if (!isSafeUrl(src, true)) return null;
        el.setAttribute('src', src.startsWith('data:') ? src : new URL(src, location.href).toString());
        const alt = node.getAttribute('alt');
        if (alt) el.setAttribute('alt', alt);
      }
      for (const child of Array.from(node.childNodes)) {
        const c = cleanNode(child);
        if (c) el.appendChild(c);
      }
      return el;
    };

    const container = document.createElement('div');
    for (const child of Array.from(doc.body.childNodes)) {
      const c = cleanNode(child);
      if (c) container.appendChild(c);
    }

    const plainText = (container.textContent || '').trim();
    return {
      title: String(parsed.title || document.title || location.hostname).trim(),
      site: String(parsed.site || location.hostname).trim(),
      author: String(parsed.author || '').trim(),
      contentHtml: container.innerHTML,
      plainText
    };
  })()`

  type ExtractedArticle = {
    title: string
    site: string
    author: string
    contentHtml: string
    plainText: string
  }
  let extracted: ExtractedArticle | null = null
  try {
    extracted = (await contents.executeJavaScriptInIsolatedWorld(EXTRACT_WORLD_ID, [
      { code: script }
    ])) as ExtractedArticle | null
  } catch {
    extracted = null
  }
  if (!extracted || !extracted.contentHtml) return null

  const id = randomUUID()
  const meta: ReadingListEntryMeta = {
    id,
    url: normalizedUrl,
    title: extracted.title || normalizedUrl,
    site: extracted.site || new URL(normalizedUrl).hostname,
    author: extracted.author || '',
    excerpt: buildExcerptFromText(extracted.plainText),
    readMinutes: estimateReadingMinutes(extracted.plainText),
    savedAt: new Date().toISOString(),
    read: false
  }

  const article: ReadingListArticle = {
    ...meta,
    contentHtml: extracted.contentHtml,
    markdown: `# ${meta.title}\n\n${pickLang(`Kaynak: ${meta.url}`, `Source: ${meta.url}`)}\n\n${extracted.plainText}\n`
  }

  const task = writeQueue.then(async () => {
    const dir = getReadingDir()
    await fs.mkdir(dir, { recursive: true })
    const items = await readIndex()
    // Replace older snapshot of the same URL if present.
    const existing = items.find((item) => item.url === normalizedUrl)
    if (existing) {
      const oldPath = getArticlePath(existing.id)
      if (oldPath) await fs.unlink(oldPath).catch(() => {})
    }
    const filtered = items.filter((item) => item.url !== normalizedUrl)
    const next = [meta, ...filtered].slice(0, MAX_READING_LIST_ITEMS)
    const articlePath = getArticlePath(id)
    if (articlePath) {
      await fs.writeFile(articlePath, JSON.stringify(article), 'utf-8')
    }
    await writeIndex(next)
    return meta
  })
  writeQueue = task.catch(() => {})
  const saved = await task

  new Notification({
    title: pickLang('Çevrimdışı Okuma Listesine Eklendi', 'Added to Offline Reading List'),
    body: pickLang(
      `${saved.title} (${saved.readMinutes} dk)`,
      `${saved.title} (${saved.readMinutes} min)`
    ),
    silent: true
  }).show()
  return saved
}

export async function openOfflineReadingWindow(id: string): Promise<boolean> {
  const article = await getReadingListArticle(id)
  if (!article) return false

  const win = new BrowserWindow({
    width: 860,
    height: 780,
    minWidth: 520,
    minHeight: 420,
    backgroundColor: '#fbf6ec',
    title: pickLang(`${article.title} — Çevrimdışı Okuma`, `${article.title} — Offline Reading`),
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon: appIcon } : {}),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      javascript: false
    }
  })

  const metaParts = [
    article.site,
    article.author,
    pickLang(`${article.readMinutes} dk okuma`, `${article.readMinutes} min read`)
  ].filter(Boolean)
  const htmlLang = pickLang('tr', 'en')
  const offlineBadge = pickLang('Çevrimdışı Kopya', 'Offline Copy')
  const html = `<!doctype html>
<html lang="${htmlLang}">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: http: data:; style-src 'unsafe-inline';" />
  <title>${escapeReaderText(article.title)}</title>
  <style>
    body { margin: 0; background: #fbf6ec; color: #1b1712; font-family: Georgia, serif; line-height: 1.75; }
    @media (prefers-color-scheme: dark) {
      body { background: #181614; color: #ece6dc; }
      a { color: #e5a45c; }
      blockquote, pre { background: #24211e; }
    }
    main { max-width: 700px; margin: 0 auto; padding: 36px 24px 80px; font-size: 19px; }
    .badge { display: inline-block; font-family: Inter, system-ui, sans-serif; font-size: 12px; font-weight: 700; padding: 3px 9px; border-radius: 999px; background: rgba(201,133,62,0.18); color: #9a5612; margin-bottom: 10px; }
    h1 { margin: 0 0 10px; font-size: 2rem; line-height: 1.24; }
    .meta { margin: 0 0 26px; padding-bottom: 14px; border-bottom: 1px solid rgba(128,128,128,0.22); font-family: Inter, system-ui, sans-serif; font-size: 13.5px; opacity: 0.72; }
    img { max-width: 100%; height: auto; border-radius: 10px; display: block; margin: 16px 0; }
    blockquote { margin: 1.2em 0; padding: 8px 16px; border-left: 3px solid #c9853e; background: #f2e8d5; border-radius: 0 8px 8px 0; }
    pre { overflow-x: auto; padding: 14px; border-radius: 10px; background: #f2e8d5; font-size: 0.85em; }
  </style>
</head>
<body>
  <main>
    <span class="badge">${offlineBadge}</span>
    <h1>${escapeReaderText(article.title)}</h1>
    <p class="meta">${escapeReaderText(metaParts.join(' · '))}</p>
    <article>${article.contentHtml}</article>
  </main>
</body>
</html>`

  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
  return true
}
