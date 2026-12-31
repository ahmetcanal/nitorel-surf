import { ResourceTagsBuiltInKeys, ResourceTypes, SpaceEntryOrigin } from '@deta/types'
import { SearchResourceTags, htmlToMarkdown, markdownToHtml, useLogScope } from '@deta/utils'
import { pickLang } from '@deta/utils/i18n'
import type {
  Resource,
  ResourceJSON,
  ResourceManager,
  ResourceNote
} from '@deta/services/resources'
import type { NotebookManager } from '@deta/services/notebooks'
import { ROOT, DRAFTS, safeName, conflictPath, parseVaultPath } from './vaultPaths'
import {
  buildSourceMarkdown,
  dayOf,
  isSourceMarkdown,
  sourceUrlOf,
  transcriptMarkdown,
  type SourceKind
} from './sourceMarkdown'

/*
 * Nitorel Surf notes <-> the Nitorel vault (sync.nitorel.com, free with a Nitorel account).
 *
 * Every note becomes `Surf/<notebook>/<title>.md` (notes outside a notebook: `Surf/Taslaklar/`),
 * so it also shows up in Nitorel's web and Linux apps. Writes are etag-checked; the sync proxy in
 * the main process only reaches the `Surf/` folder.
 *
 * Rules, per note, against what both sides looked like at the last sync:
 * - only Surf changed: upload; only the vault changed: import into the Surf note.
 * - both changed: Surf's text goes to "<title> (çakışma Surf <time>).md" in the vault, then the
 *   vault's text is imported. Nothing is lost; the copy shows up in Nitorel.
 * - deleted in the vault, unchanged in Surf: the note stays in Surf, unlinked (not re-uploaded).
 * - deleted in Surf, unchanged in the vault: the file is deleted from the vault (etag-checked).
 * - a new vault file under `Surf/` becomes a Surf note in the matching notebook.
 *
 * Saved pages and videos in a notebook go one way, Surf -> vault, as `Surf/<notebook>/<title>.md`
 * marked `surf: sayfa` / `surf: video` (see sourceMarkdown.ts), so they are never imported back as
 * notes. A source file edited in the vault is left alone; one deleted in the vault is not written
 * again; a source removed from its notebook or deleted in Surf is deleted from the vault, unless it
 * was edited there.
 */

const log = useLogScope('Nitorel Sync')

const STATE_KEY = 'nitorel-sync-v1'
const MAX_BYTES = 2 * 1024 * 1024
const FIRST_RUN_DELAY_MS = 15_000
const INTERVAL_MS = 5 * 60_000
/** A video whose transcript could not be fetched is retried after this long. */
const TRANSCRIPT_RETRY_MS = 24 * 60 * 60_000
/** Page text beyond this is cut so the file stays under MAX_BYTES. */
const MAX_SOURCE_CHARS = 400_000

export type SyncStatus =
  | 'idle'
  | 'syncing'
  | 'ok'
  | 'signed-out'
  | 'pro-required'
  | 'conflict'
  | 'offline'
  | 'error'

export type AccountState =
  | { signedIn: false }
  | { signedIn: true; email: string; name: string; picture?: string }

type Entry = { path: string; etag: string; hash: string }
/** `fp`: fingerprint of what the file was built from; `retryAt`: written without its transcript. */
type SourceEntry = { path: string; etag: string; fp: string; retryAt?: number }
type State = {
  account: string
  entries: Record<string, Entry>
  /** Notes whose vault file was deleted elsewhere: kept in Surf, never re-uploaded. */
  unlinked: string[]
  sources: Record<string, SourceEntry>
  /** Sources whose vault file was deleted elsewhere: never written again. */
  sourcesUnlinked: string[]
}
type LocalSource = { resource: Resource; kind: SourceKind; folder: string; notebook: string }
type SyncAnswer = { status: number; etag: string | null; body: string }
type SyncReq = {
  method: 'GET' | 'PUT' | 'DELETE'
  endpoint: 'files' | 'file'
  path?: string
  cursor?: string
  body?: string
  ifMatch?: string
  ifNoneMatch?: '*'
}

class HttpStatusError extends Error {
  constructor(public status: number) {
    super(`sync ${status}`)
  }
}

const api = () =>
  window.api as unknown as {
    nitorelAccount: () => Promise<AccountState>
    nitorelSignIn: () => Promise<AccountState | { error: string }>
    nitorelSignOut: () => Promise<AccountState>
    nitorelSync: (req: SyncReq) => Promise<SyncAnswer>
  }

/** Saved pages (links, articles, posts), YouTube videos and PDF/document resources. */
function sourceKindOf(type: string): SourceKind | null {
  if (type === ResourceTypes.POST_YOUTUBE) return 'video'
  if (
    type === ResourceTypes.PDF ||
    (type.startsWith(ResourceTypes.DOCUMENT) && type !== ResourceTypes.DOCUMENT_SPACE_NOTE)
  ) {
    return 'belge'
  }
  if (
    type.startsWith(ResourceTypes.LINK) ||
    type.startsWith(ResourceTypes.ARTICLE) ||
    type.startsWith(ResourceTypes.POST)
  ) {
    return 'sayfa'
  }
  return null
}

async function sha(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

export class NitorelSync {
  status = $state<SyncStatus>('idle')
  account = $state<AccountState>({ signedIn: false })
  lastSyncAt = $state<number | null>(null)
  lastError = $state<string | null>(null)
  conflicts = $state(0)

  private running = false
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(
    private resources: ResourceManager,
    private notebooks: NotebookManager
  ) {}

  start() {
    this.refreshAccount()
    setTimeout(() => this.sync(), FIRST_RUN_DELAY_MS)
    this.timer = setInterval(() => this.sync(), INTERVAL_MS)
  }

  stop() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  async refreshAccount() {
    try {
      this.account = await api().nitorelAccount()
      if (!this.account.signedIn) this.status = 'signed-out'
      else if (this.status === 'signed-out') this.status = 'idle'
    } catch (err) {
      log.error('account check failed', err)
      this.status = 'error'
      this.lastError = pickLang(
        `Hesap kontrolü başarısız: ${String((err as Error)?.message ?? err)}`,
        `Account check failed: ${String((err as Error)?.message ?? err)}`
      )
    }
    return this.account
  }

  async signIn() {
    this.lastError = null
    const result = await api().nitorelSignIn()
    if ('error' in result) {
      if (result.error !== 'cancelled') this.lastError = result.error
      return false
    }
    this.account = result
    this.lastError = null
    this.status = 'idle'
    this.sync()
    return true
  }

  async signOut() {
    this.account = await api().nitorelSignOut()
    this.status = 'signed-out'
    this.lastSyncAt = null
  }

  private loadState(account: string): State {
    // Corrupt sync state must stop the sync: silently starting fresh would lose
    // the local-to-remote mapping and duplicate or orphan files in the vault.
    const s = JSON.parse(localStorage.getItem(STATE_KEY) ?? 'null') as State | null
    if (s && s.account === account) {
      return {
        ...s,
        unlinked: s.unlinked ?? [],
        sources: s.sources ?? {},
        sourcesUnlinked: s.sourcesUnlinked ?? []
      }
    }
    // Another account (or none yet): start fresh, nothing from the old account is reused.
    return { account, entries: {}, unlinked: [], sources: {}, sourcesUnlinked: [] }
  }

  private saveState(state: State) {
    localStorage.setItem(STATE_KEY, JSON.stringify(state))
  }

  private async call(req: SyncReq, ok: number[] = [200]): Promise<SyncAnswer> {
    const answer = await api().nitorelSync(req)
    if (!ok.includes(answer.status)) throw new HttpStatusError(answer.status)
    return answer
  }

  private async remoteFiles(): Promise<Map<string, string>> {
    const files = new Map<string, string>()
    let cursor: string | undefined
    do {
      const page = await this.call({ method: 'GET', endpoint: 'files', cursor })
      const data = JSON.parse(page.body) as {
        files: { path: string; etag: string }[]
        cursor: string | null
      }
      for (const f of data.files) files.set(f.path, f.etag)
      cursor = data.cursor ?? undefined
    } while (cursor)
    return files
  }

  /** Every Surf note with the vault path it belongs to, and the pages and videos in notebooks. */
  private async localItems() {
    await this.notebooks.loadNotebooks()
    const folderOf = new Map<string, string>()
    const sourceAt = new Map<string, { kind: SourceKind; folder: string; notebook: string }>()
    for (const nb of this.notebooks.sortedNotebooks) {
      const folder = safeName(nb.nameValue, pickLang('Defter', 'Notebook'))
      const entries = (await this.notebooks.getNotebookContents(nb.id)) ?? []
      for (const e of entries) {
        if (e.manually_added === SpaceEntryOrigin.Blacklisted) continue
        const type = e.resource_type ?? ''
        if (type === ResourceTypes.DOCUMENT_SPACE_NOTE) {
          if (!folderOf.has(e.entry_id)) folderOf.set(e.entry_id, folder)
          continue
        }
        const kind = sourceKindOf(type)
        if (kind && !sourceAt.has(e.entry_id)) {
          sourceAt.set(e.entry_id, { kind, folder, notebook: nb.nameValue })
        }
      }
    }
    const sources: LocalSource[] = []
    for (const [id, at] of sourceAt) {
      const resource = await this.resources.getResource(id)
      if (resource && !resource.deleted) sources.push({ resource, ...at })
    }
    const notes = (await this.resources.listAllResourcesByTags([
      SearchResourceTags.ResourceType(ResourceTypes.DOCUMENT_SPACE_NOTE),
      SearchResourceTags.Deleted(false),
      SearchResourceTags.NotExists(ResourceTagsBuiltInKeys.SILENT),
      SearchResourceTags.NotExists(ResourceTagsBuiltInKeys.EMPTY_RESOURCE)
    ])) as ResourceNote[]
    const locals = notes
      .filter((n) => n.type === ResourceTypes.DOCUMENT_SPACE_NOTE)
      .map((note) => ({
        note,
        folder: folderOf.get(note.id) ?? DRAFTS,
        title: safeName(note.metadata?.name ?? '', pickLang('Adsız not', 'Untitled note'))
      }))
    return { locals, sources, notebookCount: this.notebooks.sortedNotebooks.length }
  }

  /** Builds the source's Markdown file; `partial` when a video's transcript is missing. */
  private async sourceMarkdown(src: LocalSource): Promise<{ md: string; partial: boolean }> {
    const r = src.resource
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let data: Record<string, any> = {}
    try {
      // Binary PDFs may not hold a JSON payload; fall back cleanly to resource metadata.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      data = ((await (r as ResourceJSON<any>).getParsedData()) ?? {}) as Record<string, any>
    } catch (err) {
      log.warn('source payload is not JSON, using metadata only', r.id, err)
    }
    const str = (v: unknown) => (typeof v === 'string' ? v : '')
    const url = r.url || str(data.url) || str(data.downloadURL)
    let body = ''
    let partial = false
    let image = str(data.image) || (Array.isArray(data.images) ? str(data.images[0]) : '')

    if (src.kind === 'video') {
      if (data.post_id) image = `https://img.youtube.com/vi/${data.post_id}/mqdefault.jpg`
      try {
        const t = url ? await this.resources.sffs.getAIYoutubeTranscript(url) : null
        body = t ? transcriptMarkdown(url, t.metadata?.transcript_pieces ?? []) : ''
      } catch (err) {
        log.warn('transcript not available', r.id, err)
      }
      partial = !body
    } else if (src.kind === 'belge') {
      const html = str(data.content_html)
      const plain = str(data.content_plain) || str(data.text)
      body = r.path?.endsWith('.md') || !html ? plain : await htmlToMarkdown(html)
      if (body.length > MAX_SOURCE_CHARS) {
        body =
          body.slice(0, MAX_SOURCE_CHARS) +
          pickLang(
            "\n\n… (metin kısaltıldı, tamamı Surf'te)",
            '\n\n… (text truncated, full text in Surf)'
          )
      }
      if (!body.trim()) {
        const fileName = r.path ? r.path.split(/[\\/]/).pop() : ''
        const fileHint = fileName ? ` (\`${fileName}\`)` : ''
        body = pickLang(
          `> Bu belge${fileHint} ikili dosya olarak Surf içinde yerelde saklanır; ` +
            `metin içeriği çıkarılamadığı için yalnız kaynak kaydı aktarıldı.`,
          `> This document${fileHint} is stored locally as a binary file in Surf; ` +
            `only the source record was exported because text could not be extracted.`
        )
      }
    } else {
      const html = str(data.content_html)
      const plain = str(data.content_plain)
      body = r.path?.endsWith('.md') || !html ? plain : await htmlToMarkdown(html)
      if (body.length > MAX_SOURCE_CHARS) {
        body =
          body.slice(0, MAX_SOURCE_CHARS) +
          pickLang(
            "\n\n… (metin kısaltıldı, tamamı Surf'te)",
            '\n\n… (text truncated, full text in Surf)'
          )
      }
    }

    let site = str(data.site_name) || str(data.provider)
    if (!site && url) {
      try {
        site = new URL(url).hostname.replace(/^www\./, '')
      } catch (err) {
        log.warn('source has an unparseable URL, site name left empty', r.id, url, err)
      }
    }

    const md = buildSourceMarkdown({
      kind: src.kind,
      title: r.metadata?.name || str(data.title) || url,
      url,
      author: str(data.author_fullname) || str(data.author),
      published: str(data.date_published),
      site,
      image,
      // YouTube descriptions from the parser are often wrong (see resourcePreview.ts).
      description: src.kind === 'video' ? '' : str(data.description) || str(data.excerpt),
      notebook: src.notebook,
      saved: dayOf(r.createdAt),
      body
    })
    return { md, partial }
  }

  private sourceFingerprint(src: LocalSource): Promise<string> {
    const r = src.resource
    return sha(
      JSON.stringify([r.type, r.updatedAt, r.metadata?.name ?? '', r.url ?? '', src.folder])
    )
  }

  private sourceTitle(src: LocalSource): string {
    return safeName(
      src.resource.metadata?.name || src.resource.url || '',
      pickLang('Adsız kaynak', 'Untitled source')
    )
  }

  private async markdownOf(note: ResourceNote): Promise<string> {
    const html = (await note.getContent(true)) as unknown as { subscribe: Function }
    let value = ''
    html.subscribe((v: string) => (value = v ?? ''))()
    return (await htmlToMarkdown(value, true)).trim() + '\n'
  }

  /** Writes vault Markdown into a Surf note; returns the hash of what Surf now holds. */
  private async importInto(note: ResourceNote, markdown: string): Promise<string> {
    await note.updateContent(await markdownToHtml(markdown))
    return sha(await this.markdownOf(note))
  }

  private async notebookIdFor(name: string): Promise<string> {
    const found = this.notebooks.sortedNotebooks.find((nb) => nb.nameValue === name)
    if (found) return found.id
    const created = await this.notebooks.createNotebook({ name, pinned: false })
    return created.id
  }

  private async syncSources(
    state: State,
    sources: LocalSource[],
    notebookCount: number,
    remote: Map<string, string>,
    taken: Set<string>,
    freePath: (folder: string, title: string) => string
  ) {
    const fits = (md: string) => new TextEncoder().encode(md).length <= MAX_BYTES
    const liveIds = new Set(sources.map((s) => s.resource.id))

    // Removed from every notebook or deleted in Surf. With no notebooks listed at all (a failed
    // load looks the same) nothing is deleted.
    if (notebookCount > 0) {
      for (const [id, entry] of Object.entries(state.sources)) {
        if (liveIds.has(id)) continue
        const etag = remote.get(entry.path)
        if (etag && etag === entry.etag) {
          await this.call(
            { method: 'DELETE', endpoint: 'file', path: entry.path, ifMatch: etag },
            [200, 204, 404, 412]
          )
          remote.delete(entry.path)
        }
        delete state.sources[id]
        taken.delete(entry.path)
      }
    }

    for (const src of sources) {
      const id = src.resource.id
      if (state.sourcesUnlinked.includes(id)) continue
      const fp = await this.sourceFingerprint(src)
      const title = this.sourceTitle(src)
      const wanted = `${ROOT}/${src.folder}/${title}.md`
      const entry = state.sources[id]

      if (!entry) {
        const { md, partial } = await this.sourceMarkdown(src)
        if (!fits(md)) {
          log.warn('source too large for sync, skipped', id)
          continue
        }
        const retryAt = partial ? Date.now() + TRANSCRIPT_RETRY_MS : undefined
        // Already written for this source (another device, or state lost): take it over.
        const existingEtag = remote.get(wanted)
        if (existingEtag && !taken.has(wanted)) {
          const got = await this.call({ method: 'GET', endpoint: 'file', path: wanted }, [200, 404])
          const url = src.resource.url
          if (
            got.status === 200 &&
            isSourceMarkdown(got.body) &&
            url &&
            sourceUrlOf(got.body) === url
          ) {
            taken.add(wanted)
            state.sources[id] = { path: wanted, etag: got.etag ?? existingEtag, fp, retryAt }
            continue
          }
        }
        const path = freePath(src.folder, title)
        const put = await this.call(
          { method: 'PUT', endpoint: 'file', path, body: md, ifNoneMatch: '*' },
          [200, 201, 412]
        )
        if (put.status === 412 || !put.etag) {
          taken.delete(path)
          continue
        }
        state.sources[id] = { path, etag: put.etag, fp, retryAt }
        remote.set(path, put.etag)
        continue
      }

      const remoteEtag = remote.get(entry.path)
      if (!remoteEtag) {
        // Deleted in the vault: respect that.
        state.sourcesUnlinked.push(id)
        delete state.sources[id]
        taken.delete(entry.path)
        continue
      }
      const retryDue = entry.retryAt !== undefined && Date.now() >= entry.retryAt
      if (fp === entry.fp && !retryDue) continue
      if (remoteEtag !== entry.etag) {
        // Edited in the vault: one way only, so the user's edit wins and stays.
        state.sources[id] = { ...entry, fp, retryAt: undefined }
        continue
      }

      const { md, partial } = await this.sourceMarkdown(src)
      if (!fits(md)) continue
      const retryAt = partial ? Date.now() + TRANSCRIPT_RETRY_MS : undefined
      const base = entry.path.replace(/ \(\d+\)\.md$/, '.md')

      if (base !== wanted) {
        // Renamed or moved to another notebook in Surf.
        const path = freePath(src.folder, title)
        const put = await this.call(
          { method: 'PUT', endpoint: 'file', path, body: md, ifNoneMatch: '*' },
          [200, 201, 412]
        )
        if (put.status === 412 || !put.etag) {
          taken.delete(path)
          continue
        }
        await this.call(
          { method: 'DELETE', endpoint: 'file', path: entry.path, ifMatch: entry.etag },
          [200, 204, 404, 412]
        )
        taken.delete(entry.path)
        remote.delete(entry.path)
        remote.set(path, put.etag)
        state.sources[id] = { path, etag: put.etag, fp, retryAt }
        continue
      }

      const put = await this.call(
        { method: 'PUT', endpoint: 'file', path: entry.path, body: md, ifMatch: entry.etag },
        [200, 201, 412]
      )
      if (put.status === 412 || !put.etag) continue // changed meanwhile: next run decides
      state.sources[id] = { path: entry.path, etag: put.etag, fp, retryAt }
      remote.set(entry.path, put.etag)
    }
  }

  async sync(): Promise<void> {
    if (this.running) return
    const account = await this.refreshAccount()
    if (!account.signedIn) return
    this.running = true
    this.status = 'syncing'
    let conflicts = 0
    try {
      const state = this.loadState(account.email || account.name)
      const remote = await this.remoteFiles()
      const { locals, sources, notebookCount } = await this.localItems()
      const localIds = new Set(locals.map((l) => l.note.id))
      const taken = new Set<string>([
        ...Object.values(state.entries).map((e) => e.path),
        ...Object.values(state.sources).map((e) => e.path)
      ])
      const now = new Date()

      const freePath = (folder: string, title: string) => {
        let i = 1
        let p = `${ROOT}/${folder}/${title}.md`
        while (taken.has(p) || remote.has(p)) p = `${ROOT}/${folder}/${title} (${++i}).md`
        taken.add(p)
        return p
      }

      // 1. Notes deleted in Surf.
      for (const [id, entry] of Object.entries(state.entries)) {
        if (localIds.has(id)) continue
        // Missing from the listing is not proof (a note emptied by the user is filtered out):
        // only a note the store no longer holds, or holds as deleted, counts as deleted.
        // A failed read must abort the sync, never be read as "deleted":
        // that would delete the remote copy of a note that still exists.
        const stored = await this.resources.getResource(id)
        if (stored && !stored.deleted) continue
        const etag = remote.get(entry.path)
        if (etag && etag === entry.etag) {
          await this.call(
            { method: 'DELETE', endpoint: 'file', path: entry.path, ifMatch: etag },
            [200, 204, 404, 412]
          )
          remote.delete(entry.path)
        }
        // Edited in the vault meanwhile: the file stays and is imported again below.
        delete state.entries[id]
        taken.delete(entry.path)
      }

      // 2. Surf notes.
      for (const { note, folder, title } of locals) {
        if (state.unlinked.includes(note.id)) continue
        const md = await this.markdownOf(note)
        if (new TextEncoder().encode(md).length > MAX_BYTES) {
          log.warn('note too large for sync, skipped', note.id, title)
          this.lastError = pickLang(
            `"${title}" 2 MB kasa sınırını aştığı için atlandı.`,
            `"${title}" was skipped because it exceeds the 2 MB vault limit.`
          )
          continue
        }
        const hash = await sha(md)
        const entry = state.entries[note.id]

        if (!entry) {
          const path = freePath(folder, title)
          const put = await this.call(
            { method: 'PUT', endpoint: 'file', path, body: md, ifNoneMatch: '*' },
            [200, 201, 412]
          )
          if (put.status === 412 || !put.etag) continue
          state.entries[note.id] = { path, etag: put.etag, hash }
          remote.set(path, put.etag)
          continue
        }

        const remoteEtag = remote.get(entry.path)
        const localChanged = hash !== entry.hash

        if (!remoteEtag) {
          if (!localChanged) {
            state.unlinked.push(note.id)
            delete state.entries[note.id]
            taken.delete(entry.path)
            continue
          }
          const put = await this.call(
            { method: 'PUT', endpoint: 'file', path: entry.path, body: md, ifNoneMatch: '*' },
            [200, 201, 412]
          )
          if (put.etag) state.entries[note.id] = { ...entry, etag: put.etag, hash }
          continue
        }

        const remoteChanged = remoteEtag !== entry.etag

        if (localChanged && !remoteChanged) {
          const put = await this.call(
            { method: 'PUT', endpoint: 'file', path: entry.path, body: md, ifMatch: entry.etag },
            [200, 201, 412]
          )
          if (put.status === 412 || !put.etag) continue // changed meanwhile: next run decides
          state.entries[note.id] = { ...entry, etag: put.etag, hash }
          remote.set(entry.path, put.etag)
        } else if (remoteChanged) {
          if (localChanged) {
            conflicts++
            await this.call(
              {
                method: 'PUT',
                endpoint: 'file',
                path: conflictPath(entry.path, now),
                body: md,
                ifNoneMatch: '*'
              },
              [200, 201, 412]
            )
          }
          const got = await this.call(
            { method: 'GET', endpoint: 'file', path: entry.path },
            [200, 404]
          )
          if (got.status === 404 || !got.etag) continue
          const newHash = await this.importInto(note, got.body)
          state.entries[note.id] = { ...entry, etag: got.etag, hash: newHash }
        }

        // Renamed or moved in Surf: move the vault file once both sides agree.
        const wanted = `${ROOT}/${folder}/${title}.md`
        const current = state.entries[note.id]
        const base = current.path.replace(/ \(\d+\)\.md$/, '.md')
        if (base !== wanted && remote.get(current.path) === current.etag) {
          const path = freePath(folder, title)
          const put = await this.call(
            { method: 'PUT', endpoint: 'file', path, body: md, ifNoneMatch: '*' },
            [200, 201, 412]
          )
          if (put.etag) {
            await this.call(
              { method: 'DELETE', endpoint: 'file', path: current.path, ifMatch: current.etag },
              [200, 204, 404, 412]
            )
            taken.delete(current.path)
            remote.delete(current.path)
            remote.set(path, put.etag)
            state.entries[note.id] = { path, etag: put.etag, hash: current.hash }
          }
        }
      }

      // 3. Pages and videos in notebooks (one way, Surf -> vault).
      await this.syncSources(state, sources, notebookCount, remote, taken, freePath)

      // 4. New vault files under Surf/.
      const known = new Set([
        ...Object.values(state.entries).map((e) => e.path),
        ...Object.values(state.sources).map((e) => e.path)
      ])
      for (const [path, etag] of remote) {
        if (known.has(path) || path.includes(' (çakışma Surf ')) continue
        const parsed = parseVaultPath(path)
        if (!parsed) continue
        const got = await this.call({ method: 'GET', endpoint: 'file', path }, [200, 404])
        if (got.status === 404) continue
        // Written by a source export (another device, or state lost): not a note.
        if (isSourceMarkdown(got.body)) continue
        const note = await this.resources.createResourceNote(
          await markdownToHtml(got.body),
          { name: parsed.title },
          undefined,
          false
        )
        if (parsed.notebook) {
          await this.notebooks.addResourcesToNotebook(await this.notebookIdFor(parsed.notebook), [
            note.id
          ])
        }
        state.entries[note.id] = {
          path,
          etag: got.etag ?? etag,
          hash: await sha(await this.markdownOf(note))
        }
      }

      this.saveState(state)
      this.conflicts = conflicts
      this.lastSyncAt = Date.now()
      this.lastError = null
      this.status = conflicts > 0 ? 'conflict' : 'ok'
    } catch (err) {
      const status = err instanceof HttpStatusError ? err.status : -1
      this.status =
        status === 401
          ? 'signed-out'
          : status === 402
            ? 'pro-required'
            : status === 0 || status === 503
              ? 'offline'
              : 'error'
      if (status === 401) await this.refreshAccount()
      this.lastError = String((err as Error)?.message ?? err)
      log.warn('sync failed', err)
    } finally {
      this.running = false
    }
  }
}
