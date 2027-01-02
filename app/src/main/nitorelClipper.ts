import { app, Notification, shell, type WebContents } from 'electron'
import { promises as fs } from 'fs'
import path from 'path'
import { useLogScope } from '@deta/utils'
import { pickLang } from '@deta/utils/i18n'
// Defuddle (MIT, kepano/defuddle 0.19.13), self-contained browser build: see vendor/defuddle.LICENSE.
import defuddleSource from './vendor/defuddle.full.js?raw'
import { writeClipboardText } from './clipboard'
import { getConfig, setConfig } from './config'
import { saveToMarks, type BridgeResult } from './nitorelBridge'
import { getAccount, putMarksVaultFile } from './nitorelAccount'
import { listWebHighlights } from './webHighlightsStore'
import { normalizeHighlightUrl } from './webHighlightsPolicy'
import { getClipContentMissingText, runClipExtraction } from './nitorelClipExtract'
import {
  buildClipMarkdown,
  clipFileName,
  marksNote,
  numberedName,
  type ClipData
} from './nitorelClipFormat'

/*
 * "Marks'a ekle": a web clipper in the defuddle.md way. Defuddle runs inside the page, in an
 * isolated world (like an extension's content script: the page's own scripts never see it), finds
 * the main content and turns it into Markdown. The result is saved as a .md file:
 *   - in the Nitorel vault, `Marks/<title>.md` (free, signed in with the Nitorel account),
 *   - on this computer, in the folder picked in Settings → Nitorel,
 * and the link goes to the Marks inbox with a short note pointing at the .md.
 */

const log = useLogScope('Nitorel Clipper')

const SETTINGS_FILE = 'nitorel-clipper.json'
const VAULT_FOLDER = 'Marks'
// Any number not used elsewhere; keeps Defuddle out of the page's main world.
const CLIP_WORLD_ID = 1099
const MAX_NAME_TRIES = 20

export type ClipperSettings = {
  /** Link + note in the Marks inbox. */
  marks: boolean
  /** `Marks/<title>.md` in the Nitorel vault. */
  vault: boolean
  /** `<localFolder>/<title>.md` on this computer. */
  local: boolean
  localFolder: string
  frontmatter: boolean
  tags: string
}

export type ClipTarget = 'marks' | 'vault' | 'local'
export type ClipOutcome = {
  ok: boolean
  title: string
  /** Set when the page body could not be read and only the title and link were saved. */
  warning?: string
  /** Per target: what happened, in Turkish, for the notification and the settings page. */
  results: { target: ClipTarget; ok: boolean; text: string }[]
}

function defaultSettings(): ClipperSettings {
  return {
    marks: true,
    vault: true,
    local: true,
    localFolder: path.join(app.getPath('documents'), 'Nitorel Surf', 'Marks'),
    frontmatter: true,
    tags: 'clippings'
  }
}

export function getClipperSettings(): ClipperSettings {
  const stored = getConfig<Partial<ClipperSettings>>(app.getPath('userData'), SETTINGS_FILE)
  const base = defaultSettings()
  const pick = <K extends keyof ClipperSettings>(key: K): ClipperSettings[K] =>
    typeof stored[key] === typeof base[key] ? (stored[key] as ClipperSettings[K]) : base[key]
  const settings: ClipperSettings = {
    marks: pick('marks'),
    vault: pick('vault'),
    local: pick('local'),
    localFolder: pick('localFolder'),
    frontmatter: pick('frontmatter'),
    tags: pick('tags')
  }
  if (!path.isAbsolute(settings.localFolder)) settings.localFolder = base.localFolder
  return settings
}

/** Updates non-path clipper preferences sent from renderer IPC.
 * `localFolder` is intentionally excluded here and may only be changed via `setClipperLocalFolder`
 * from the native directory picker dialog.
 */
export function updateClipperSettings(
  patch: Partial<Omit<ClipperSettings, 'localFolder'>>
): ClipperSettings {
  const current = getClipperSettings()
  const next = { ...current }
  const allowedKeys: (keyof Omit<ClipperSettings, 'localFolder'>)[] = [
    'marks',
    'vault',
    'local',
    'frontmatter',
    'tags'
  ]
  for (const key of allowedKeys) {
    if (key in patch && typeof patch[key] === typeof current[key]) {
      ;(next as Record<string, unknown>)[key] = patch[key]
    }
  }
  next.tags = next.tags.slice(0, 300)
  setConfig(app.getPath('userData'), next, SETTINGS_FILE)
  return next
}

/** Updates `localFolder` exclusively from a user-confirmed native OS directory picker. */
export function setClipperLocalFolder(folder: string): ClipperSettings {
  const current = getClipperSettings()
  if (typeof folder !== 'string' || !path.isAbsolute(folder)) return current
  const next: ClipperSettings = { ...current, localFolder: folder }
  setConfig(app.getPath('userData'), next, SETTINGS_FILE)
  return next
}

export async function openClipFolder(): Promise<void> {
  const { localFolder } = getClipperSettings()
  await fs.mkdir(localFolder, { recursive: true })
  await shell.openPath(localFolder)
}

/** Runs Defuddle in the page (isolated world) and returns its Markdown. */
export async function extractPage(contents: WebContents): Promise<ClipData> {
  return runClipExtraction(
    (worldId, scripts, userGesture) =>
      contents.executeJavaScriptInIsolatedWorld(worldId, scripts, userGesture),
    CLIP_WORLD_ID,
    defuddleSource
  )
}

const today = () => {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

async function saveLocal(folder: string, base: string, markdown: string): Promise<string> {
  await fs.mkdir(folder, { recursive: true })
  for (let n = 1; n <= MAX_NAME_TRIES; n++) {
    const file = path.join(folder, numberedName(base, n))
    try {
      await fs.writeFile(file, markdown, { encoding: 'utf8', flag: 'wx' })
      return file
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
    }
  }
  throw new Error('too_many_same_names')
}

async function saveVault(base: string, markdown: string): Promise<string> {
  for (let n = 1; n <= MAX_NAME_TRIES; n++) {
    const vaultPath = `${VAULT_FOLDER}/${numberedName(base, n)}`
    const status = await putMarksVaultFile(vaultPath, markdown)
    if (status >= 200 && status < 300) return vaultPath
    if (status === 412) continue
    if (status === 401) throw new Error('signed-out')
    if (status === 402) throw new Error('pro-required')
    throw new Error(`http_${status}`)
  }
  throw new Error('too_many_same_names')
}

function marksText(result: BridgeResult): string {
  if (result.ok) {
    if (result.status === 'duplicate') {
      return pickLang('Marks: zaten kayıtlı', 'Marks: already saved')
    }
    if (result.status === 'queued') {
      return pickLang('Marks: çevrimdışı kuyruğa alındı', 'Marks: queued offline')
    }
    return pickLang('Marks: eklendi', 'Marks: added')
  }
  return result.reason === 'signed-out'
    ? pickLang('Marks: nitorel.com oturumu yok', 'Marks: not signed in on nitorel.com')
    : pickLang('Marks: eklenemedi', 'Marks: could not add')
}

/** Clips the page in `contents` to every target switched on in Settings → Nitorel. */
export async function clipToMarks(contents: WebContents): Promise<ClipOutcome> {
  const url = contents.getURL()
  if (!/^https?:\/\//i.test(url)) {
    return {
      ok: false,
      title: contents.getTitle(),
      results: [
        {
          target: 'marks',
          ok: false,
          text: pickLang('Yalnız web sayfaları kırpılabilir', 'Only web pages can be clipped')
        }
      ]
    }
  }

  const settings = getClipperSettings()
  let clip: ClipData
  try {
    clip = await extractPage(contents)
  } catch (err) {
    // The link is still worth keeping when the page can't be read (PDF viewer, odd pages).
    log.warn('extract failed, saving the link only', err)
    clip = {
      url,
      title: contents.getTitle(),
      author: '',
      published: '',
      description: '',
      site: '',
      image: '',
      wordCount: 0,
      content: ''
    }
  }

  const contentMissing = !clip.content.trim()
  let pageHighlights: string[] = []
  try {
    const normalized = normalizeHighlightUrl(url)
    if (normalized) {
      const all = await listWebHighlights()
      pageHighlights = all
        .filter((h) => h.normalizedUrl === normalized)
        .map((h) => h.text)
        .filter(Boolean)
    }
  } catch {
    pageHighlights = []
  }
  const markdown = buildClipMarkdown(
    pageHighlights.length ? { ...clip, highlights: pageHighlights } : clip,
    {
      frontmatter: settings.frontmatter,
      tags: settings.tags,
      created: today(),
      includeReadingStats: true
    }
  )
  const base = clipFileName(clip.title)
  const results: ClipOutcome['results'] = []
  const savedAs: string[] = []

  if (settings.vault) {
    const account = await getAccount()
    if (!account.signedIn) {
      results.push({
        target: 'vault',
        ok: false,
        text: pickLang('Kasa: Surf’te Nitorel ile giriş yap', 'Vault: sign in with Nitorel in Surf')
      })
    } else {
      try {
        const vaultPath = await saveVault(base, markdown)
        savedAs.push(`kasa/${vaultPath}`)
        results.push({
          target: 'vault',
          ok: true,
          text: pickLang(`Kasa: ${vaultPath}`, `Vault: ${vaultPath}`)
        })
      } catch (err) {
        const reason = (err as Error).message
        results.push({
          target: 'vault',
          ok: false,
          text:
            reason === 'pro-required'
              ? pickLang(
                  'Kasa: bu hesap için henüz açık değil',
                  'Vault: not enabled for this account yet'
                )
              : reason === 'signed-out'
                ? pickLang(
                    'Kasa: oturum süresi doldu, tekrar giriş yap',
                    'Vault: session expired, sign in again'
                  )
                : pickLang(`Kasa: yazılamadı (${reason})`, `Vault: write failed (${reason})`)
        })
      }
    }
  }

  if (settings.local) {
    try {
      const file = await saveLocal(settings.localFolder, base, markdown)
      savedAs.push(path.basename(file))
      results.push({
        target: 'local',
        ok: true,
        text: pickLang(`Bilgisayar: ${file}`, `Computer: ${file}`)
      })
    } catch (err) {
      log.error('local clip failed', err)
      results.push({
        target: 'local',
        ok: false,
        text: pickLang(`Bilgisayar: yazılamadı (${err})`, `Computer: write failed (${err})`)
      })
    }
  }

  if (settings.marks) {
    const result = await saveToMarks(url, marksNote(clip, savedAs))
    results.push({ target: 'marks', ok: result.ok, text: marksText(result) })
  }

  if (!results.length) {
    results.push({
      target: 'marks',
      ok: false,
      text: pickLang('Ayarlar → Nitorel’de bir hedef aç', 'Enable a target in Settings → Nitorel')
    })
  }

  return {
    ok: results.some((r) => r.ok),
    title: clip.title || url,
    ...(contentMissing ? { warning: getClipContentMissingText() } : {}),
    results
  }
}

/** One line per target, with the "content missing" warning first when there is one. */
export function clipOutcomeLines(outcome: ClipOutcome): string[] {
  const lines = outcome.results.map((r) => `${r.ok ? '✓' : '✗'} ${r.text}`)
  return outcome.warning ? [`⚠ ${outcome.warning}`, ...lines] : lines
}

/** Desktop notification (mako on Omarchy) with one line per target. */
export function notifyClip(outcome: ClipOutcome): void {
  const title = outcome.ok
    ? pickLang(`Marks'a eklendi · ${outcome.title}`, `Saved to Marks · ${outcome.title}`)
    : pickLang("Marks'a eklenemedi", 'Could not save to Marks')
  const body = clipOutcomeLines(outcome).join('\n')
  if (Notification.isSupported()) new Notification({ title, body, silent: true }).show()
  log.log(title, body)
}

/** Extracts the active web page as clean Obsidian/Nitorel Markdown (with saved highlights) and copies it to clipboard. */
export async function clipPageToClipboard(
  contents: WebContents
): Promise<{ ok: boolean; title: string; warning?: string }> {
  const url = contents.getURL()
  if (!/^https?:\/\//i.test(url)) {
    return {
      ok: false,
      title: contents.getTitle(),
      warning: pickLang('Yalnız web sayfaları kopyalanabilir', 'Only web pages can be copied')
    }
  }
  const settings = getClipperSettings()
  let clip: ClipData
  try {
    clip = await extractPage(contents)
  } catch (err) {
    log.warn('clipboard clip extract failed, copying link fallback', err)
    clip = {
      url,
      title: contents.getTitle(),
      author: '',
      published: '',
      description: '',
      site: '',
      image: '',
      wordCount: 0,
      content: ''
    }
  }
  let pageHighlights: string[] = []
  try {
    const normalized = normalizeHighlightUrl(url)
    if (normalized) {
      const all = await listWebHighlights()
      pageHighlights = all
        .filter((h) => h.normalizedUrl === normalized)
        .map((h) => h.text)
        .filter(Boolean)
    }
  } catch {
    pageHighlights = []
  }
  const markdown = buildClipMarkdown(
    pageHighlights.length ? { ...clip, highlights: pageHighlights } : clip,
    {
      frontmatter: settings.frontmatter,
      tags: settings.tags,
      created: today(),
      includeReadingStats: true
    }
  )
  await writeClipboardText(markdown)
  const title = clip.title.trim() || url
  if (Notification.isSupported()) {
    new Notification({
      title: pickLang('Sayfa Markdown olarak kopyalandı', 'Page copied as Markdown'),
      body: title,
      silent: true
    }).show()
  }
  return {
    ok: true,
    title,
    ...(!clip.content.trim() ? { warning: getClipContentMissingText() } : {})
  }
}

/**
 * Exports persistent web highlights directly into the configured local Markdown vault folder
 * (Obsidian / Logseq compatible, works completely offline and without a Nitorel account).
 */
export async function exportHighlightsToLocalVault(urlFilter?: string): Promise<{
  ok: boolean
  filePath?: string
  count: number
  error?: string
}> {
  try {
    const settings = getClipperSettings()
    const all = await listWebHighlights()
    const normalizedFilter = urlFilter ? normalizeHighlightUrl(urlFilter) : null
    const matched = normalizedFilter ? all.filter((h) => h.normalizedUrl === normalizedFilter) : all
    if (matched.length === 0) {
      return {
        ok: false,
        count: 0,
        error: pickLang(
          'Dışa aktarılacak kayıtlı vurgu bulunamadı.',
          'No saved highlights found to export.'
        )
      }
    }

    const byUrl = new Map<string, typeof matched>()
    for (const h of matched) {
      const key = h.url || h.normalizedUrl || 'unknown'
      const group = byUrl.get(key) ?? []
      group.push(h)
      byUrl.set(key, group)
    }

    const created = today()
    const lines: string[] = []
    if (settings.frontmatter) {
      lines.push('---')
      lines.push(`title: "${pickLang('Web Vurguları', 'Web Highlights')} (${created})"`)
      lines.push(`created: ${created}`)
      lines.push(`highlights: ${matched.length}`)
      lines.push(`tags:`)
      lines.push(`  - highlights`)
      if (settings.tags.trim()) {
        for (const tag of settings.tags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
          .slice(0, 8)) {
          lines.push(`  - ${tag}`)
        }
      }
      lines.push('---', '')
    }
    lines.push(`# ${pickLang('Web Vurguları', 'Web Highlights')} (${created})`, '')

    for (const [pageUrl, items] of byUrl) {
      const pageTitle = items[0]?.title?.trim() || pageUrl
      lines.push(`## [${pageTitle}](${pageUrl})`, '')
      for (const item of items) {
        const clean = item.text.replace(/\s+/g, ' ').trim()
        if (!clean) continue
        lines.push(`> ${clean}`, '')
      }
    }

    const base = clipFileName(
      normalizedFilter
        ? `${matched[0]?.title || 'highlights'}-highlights`
        : `web-highlights-${created}`
    )
    const filePath = await saveLocal(settings.localFolder, base, lines.join('\n'))
    if (Notification.isSupported()) {
      new Notification({
        title: pickLang('Vurgular yerel kasaya kaydedildi', 'Highlights exported to local vault'),
        body: `${matched.length} · ${path.basename(filePath)}`,
        silent: true
      }).show()
    }
    return { ok: true, filePath, count: matched.length }
  } catch (err) {
    return {
      ok: false,
      count: 0,
      error: err instanceof Error ? err.message : String(err)
    }
  }
}
