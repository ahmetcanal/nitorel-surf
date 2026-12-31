import { app, Notification, type WebContents } from 'electron'
import { pickLang } from '@deta/utils/i18n'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import {
  formatHighlightsAsMarkdown,
  MAX_HIGHLIGHTS_PER_URL,
  MAX_HIGHLIGHTS_TOTAL,
  normalizeHighlightUrl,
  sanitizeHighlightText,
  type WebHighlightRecord
} from './webHighlightsPolicy'

const STORAGE_FILENAME = 'surf-highlights.json'
const HIGHLIGHT_WORLD_ID = 1101

let cachedHighlights: WebHighlightRecord[] | null = null
let writeQueue: Promise<unknown> = Promise.resolve()

function getStoragePath(): string {
  return path.join(app.getPath('userData'), STORAGE_FILENAME)
}

async function readStore(): Promise<WebHighlightRecord[]> {
  if (cachedHighlights) return cachedHighlights
  try {
    const raw = await fs.readFile(getStoragePath(), 'utf-8')
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      cachedHighlights = parsed.filter((item): item is WebHighlightRecord =>
        Boolean(
          item &&
            typeof item.id === 'string' &&
            typeof item.normalizedUrl === 'string' &&
            typeof item.text === 'string'
        )
      )
      return cachedHighlights
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      // keep empty fallback on parse failure without overwriting until user writes
    }
  }
  cachedHighlights = []
  return cachedHighlights
}

async function writeStore(records: WebHighlightRecord[]): Promise<void> {
  const filePath = getStoragePath()
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`
  await fs.writeFile(tmpPath, JSON.stringify(records, null, 2), 'utf-8')
  await fs.rename(tmpPath, filePath)
  cachedHighlights = records
}

export async function listWebHighlights(): Promise<WebHighlightRecord[]> {
  const list = await readStore()
  return [...list].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
}

export async function deleteWebHighlight(id: string): Promise<WebHighlightRecord[]> {
  const task = writeQueue.then(async () => {
    const current = await readStore()
    const next = current.filter((h) => h.id !== id)
    if (next.length !== current.length) {
      await writeStore(next)
    }
    return [...next].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
  })
  writeQueue = task.catch(() => {})
  return task
}

export async function exportUrlHighlightsMarkdown(rawUrl: string): Promise<string | null> {
  const normalized = normalizeHighlightUrl(rawUrl)
  if (!normalized) return null
  const list = (await readStore()).filter((h) => h.normalizedUrl === normalized)
  if (list.length === 0) return null
  return formatHighlightsAsMarkdown(list[0].url, list[0].title, list)
}

async function applyHighlightsInPage(
  contents: WebContents,
  highlights: readonly WebHighlightRecord[]
): Promise<void> {
  if (!contents || contents.isDestroyed() || highlights.length === 0) return
  const payloadJson = JSON.stringify(
    highlights.map((h) => ({ id: h.id, text: h.text, prefix: h.prefix, suffix: h.suffix }))
  )

  const script = `(() => {
    const STYLE_ID = 'nitorel-surf-highlight-style';
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = 'mark[data-nitorel-hl]{background:rgba(245,194,95,0.42);color:inherit;border-radius:3px;padding:0 2px;box-decoration-break:clone;}';
      (document.head || document.documentElement).appendChild(style);
    }

    const items = ${payloadJson};
    const body = document.body;
    if (!body) return;

    const alreadyApplied = new Set(
      Array.from(document.querySelectorAll('mark[data-nitorel-hl]')).map((el) =>
        el.getAttribute('data-nitorel-hl')
      )
    );

    const wrapFirstMatch = (item) => {
      if (alreadyApplied.has(item.id) || !item.text) return;
      const needle = item.text;
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          const parent = node.parentElement;
          if (!parent) return NodeFilter.FILTER_REJECT;
          const tag = parent.tagName;
          if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'MARK') {
            return NodeFilter.FILTER_REJECT;
          }
          return node.nodeValue && node.nodeValue.includes(needle)
            ? NodeFilter.FILTER_ACCEPT
            : NodeFilter.FILTER_SKIP;
        }
      });

      const matches = [];
      let n;
      while ((n = walker.nextNode())) {
        matches.push(n);
      }
      if (matches.length === 0) return;

      let chosen = matches[0];
      if (matches.length > 1 && (item.prefix || item.suffix)) {
        for (const cand of matches) {
          const val = cand.nodeValue || '';
          const idx = val.indexOf(needle);
          const before = val.slice(Math.max(0, idx - 24), idx);
          const after = val.slice(idx + needle.length, idx + needle.length + 24);
          if ((item.prefix && before.includes(item.prefix.slice(-12))) || (item.suffix && after.includes(item.suffix.slice(0, 12)))) {
            chosen = cand;
            break;
          }
        }
      }

      const value = chosen.nodeValue || '';
      const start = value.indexOf(needle);
      if (start < 0) return;

      const range = document.createRange();
      range.setStart(chosen, start);
      range.setEnd(chosen, start + needle.length);
      const mark = document.createElement('mark');
      mark.setAttribute('data-nitorel-hl', item.id);
      mark.title = ${JSON.stringify(
        pickLang('Nitorel Surf kalıcı vurgusu', 'Nitorel Surf persistent highlight')
      )};
      try {
        range.surroundContents(mark);
        alreadyApplied.add(item.id);
      } catch {}
    };

    for (const item of items) {
      wrapFirstMatch(item);
    }
  })()`

  try {
    await contents.executeJavaScriptInIsolatedWorld(HIGHLIGHT_WORLD_ID, [{ code: script }])
  } catch {
    // ignore if page navigated away
  }
}

export async function restoreHighlightsOnWebContents(contents: WebContents): Promise<void> {
  if (!contents || contents.isDestroyed()) return
  const normalized = normalizeHighlightUrl(contents.getURL())
  if (!normalized) return
  const list = (await readStore()).filter((h) => h.normalizedUrl === normalized)
  if (list.length === 0) return
  await applyHighlightsInPage(contents, list)
}

export async function captureAndSaveSelectionHighlight(
  contents: WebContents,
  fallbackSelectionText = ''
): Promise<WebHighlightRecord | null> {
  if (!contents || contents.isDestroyed()) return null
  const url = contents.getURL()
  const normalizedUrl = normalizeHighlightUrl(url)
  if (!normalizedUrl) return null

  let extracted: { text: string; prefix: string; suffix: string } | null = null
  try {
    extracted = (await contents.executeJavaScriptInIsolatedWorld(HIGHLIGHT_WORLD_ID, [
      {
        code: `(() => {
          const sel = window.getSelection();
          const text = sel ? String(sel) : '';
          let prefix = '';
          let suffix = '';
          if (sel && sel.rangeCount > 0) {
            const range = sel.getRangeAt(0);
            const containerText = range.startContainer && range.startContainer.nodeValue || '';
            if (containerText) {
              prefix = containerText.slice(Math.max(0, range.startOffset - 24), range.startOffset);
              suffix = containerText.slice(range.endOffset, range.endOffset + 24);
            }
          }
          return { text, prefix, suffix };
        })()`
      }
    ])) as { text: string; prefix: string; suffix: string } | null
  } catch {
    extracted = null
  }

  const text = sanitizeHighlightText(extracted?.text || fallbackSelectionText)
  if (!text) return null

  const record: WebHighlightRecord = {
    id: randomUUID(),
    url,
    normalizedUrl,
    title: contents.getTitle() || url,
    text,
    prefix: (extracted?.prefix ?? '').slice(-24),
    suffix: (extracted?.suffix ?? '').slice(0, 24),
    color: 'amber',
    createdAt: new Date().toISOString()
  }

  const task = writeQueue.then(async (): Promise<WebHighlightRecord | null> => {
    const current = await readStore()
    const duplicate = current.find(
      (h) => h.normalizedUrl === record.normalizedUrl && h.text === record.text
    )
    if (duplicate) return duplicate
    const perUrlCount = current.filter((h) => h.normalizedUrl === record.normalizedUrl).length
    if (perUrlCount >= MAX_HIGHLIGHTS_PER_URL) return null
    const next = [record, ...current].slice(0, MAX_HIGHLIGHTS_TOTAL)
    await writeStore(next)
    return record
  })
  writeQueue = task.catch(() => {})
  const saved = await task

  if (!saved) return null
  await applyHighlightsInPage(contents, [saved])
  new Notification({
    title: pickLang('Kalıcı Vurgu Kaydedildi', 'Persistent Highlight Saved'),
    body: text.length > 90 ? `${text.slice(0, 87)}…` : text,
    silent: true
  }).show()
  return saved
}
