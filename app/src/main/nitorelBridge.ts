import { BrowserWindow, Notification, session } from 'electron'
import { randomUUID } from 'crypto'
import { useLogScope } from '@deta/utils'
import { pickLang } from '@deta/utils/i18n'
import {
  enqueueOfflineCapture,
  flushOfflineCaptureQueue,
  getOfflineCaptureQueueCount,
  startOfflineCaptureFlusher,
  stopOfflineCaptureFlusher,
  type FlushStepOutcome
} from './nitorelCaptureQueue'
import { isTransientCaptureError, type QueuedCapturePayload } from './nitorelCaptureQueuePolicy'
import {
  type DumpNote,
  formatDumpCaptureText,
  parseDumpCaptureLists,
  parseDumpNotes,
  parseDumpSharedLists,
  isUnchangedDumpAnswer,
  DUMP_CAPTURE_TEXT_MAX,
  type DumpSharedList
} from './nitorelDumpPolicy'
import {
  formatSelectionMarksNote,
  hasDuplicateCollectionName,
  MARKS_TITLE_MAX,
  mergeSelectionIntoExistingNote,
  normalizeMarksCollectionColor,
  OperationDeduplicator,
  parseBridgeFetchAnswer,
  parseMarksLibraryResponse,
  parseNitorelAccountAnswer,
  verifyBookmarkHasQuoteInCollection,
  type BridgeFetchAnswer,
  type MarksCollectionCreateResult,
  type MarksLibraryResult,
  type SelectionDumpSaveInput,
  type SelectionMarksSaveInput,
  type SelectionMarksSaveResult
} from './nitorelMarksPolicy'

/*
 * Nitorel bridge: sends what the user picks in Nitorel Surf to their Nitorel account.
 *
 * Nitorel's capture APIs (Dump, Marks) are origin-locked to https://nitorel.com and
 * authenticate with the shared .nitorel.com session cookie. Nitorel Surf's web tabs use the
 * `persist:horizon` session, so signing in at nitorel.com/profil in a normal tab is
 * enough. The requests run inside a hidden window on a static nitorel.com page in that
 * same session: real origin, real cookies, no token stored by Nitorel Surf.
 */

const log = useLogScope('Nitorel Bridge')

export const NITOREL_ORIGIN = 'https://nitorel.com'
export const NITOREL_PROFILE = 'https://nitorel.com/profil'
const BRIDGE_PAGE = 'https://nitorel.com/robots.txt'
const AUTH_SESSION = 'https://auth.nitorel.com/api/auth/get-session'
const DUMP_CAPTURE = 'https://dump.nitorel.com/api/dump/capture'
const DUMP_NOTES = 'https://dump.nitorel.com/api/dump/one/notes'
const DUMP_SHARED = 'https://dump.nitorel.com/api/dump/one/shared'
const MARKS_CAPTURE = 'https://marks.nitorel.com/api/marks/capture'
const MARKS_PROJECTS = 'https://marks.nitorel.com/api/marks/one/projects'
const MARKS_LIBRARY = 'https://marks.nitorel.com/api/marks/one/library'
const DAY_ENTRIES = 'https://day.nitorel.com/api/one/entries'
const TEXT_MAX = 2000
const DAY_TEXT_MAX = 20_000
const REQUEST_TIMEOUT_MS = 10_000

const marksSelectionDedup = new OperationDeduplicator<SelectionMarksSaveResult>()
const dumpSelectionDedup = new OperationDeduplicator<BridgeResult>()

function getLoopbackFixtureOrigin(): string | null {
  const raw = process.env.NITOREL_SURF_FIXTURE_ORIGIN?.trim()
  if (!raw) return null
  // An invalid or non-loopback fixture origin is a misconfiguration: fail loudly
  // instead of silently falling back to the real Nitorel endpoints.
  const parsed = new URL(raw)
  if (
    parsed.protocol !== 'http:' ||
    (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost')
  ) {
    throw new Error(`NITOREL_SURF_FIXTURE_ORIGIN must be an http loopback origin, got: ${raw}`)
  }
  return parsed.origin
}

export type BridgeResult =
  | { ok: true; status: 'saved' | 'duplicate' | 'queued' }
  | { ok: false; reason: 'signed-out' | 'failed'; detail?: string }

type FetchAnswer = BridgeFetchAnswer

let bridgeWindow: BrowserWindow | null = null
let bridgeReady: Promise<BrowserWindow> | null = null

function getBridge(): Promise<BrowserWindow> {
  if (bridgeWindow && !bridgeWindow.isDestroyed() && bridgeReady) return bridgeReady

  bridgeWindow = new BrowserWindow({
    show: false,
    width: 400,
    height: 300,
    skipTaskbar: true,
    webPreferences: {
      session: session.fromPartition('persist:horizon'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: true
    }
  })
  const win = bridgeWindow

  // This hidden window is a credentialed transport, not a browser tab.
  // Only the explicit loadURL below may navigate it; deny renderer navigation,
  // server redirects and popups before loading any remote content.
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.on('will-redirect', (event) => event.preventDefault())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  win.on('closed', () => {
    if (bridgeWindow === win) {
      bridgeWindow = null
      bridgeReady = null
    }
  })

  bridgeReady = win
    .loadURL(BRIDGE_PAGE)
    .then(() => {
      if (win.webContents.getURL() !== BRIDGE_PAGE) {
        throw new Error('Unexpected Nitorel bridge page')
      }
      return win
    })
    .catch((err) => {
      log.error('bridge page failed to load', err)
      if (!win.isDestroyed()) win.destroy()
      throw err
    })
  return bridgeReady
}

/** Runs one credentialed fetch from the nitorel.com origin. */
async function bridgeFetch(
  url: string,
  init: { method: 'GET' | 'POST'; body?: unknown }
): Promise<FetchAnswer> {
  const fixtureOrigin = getLoopbackFixtureOrigin()
  if (fixtureOrigin) {
    const target = new URL(url)
    const fixtureUrl = `${fixtureOrigin}${target.pathname}${target.search}`
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    try {
      const response = await fetch(fixtureUrl, {
        method: init.method,
        headers: {
          origin: NITOREL_ORIGIN,
          ...(init.body !== undefined ? { 'content-type': 'application/json' } : {})
        },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
        signal: controller.signal
      })
      const text = await response.text()
      return parseBridgeFetchAnswer(response.status, text)
    } catch (error) {
      return { status: 0, body: String(error) }
    } finally {
      clearTimeout(timer)
    }
  }

  const win = await getBridge()
  // Fail closed if the bridge no longer points to the expected document.
  if (win.isDestroyed() || win.webContents.getURL() !== BRIDGE_PAGE) {
    if (!win.isDestroyed()) win.destroy()
    throw new Error('Unexpected Nitorel bridge page')
  }
  const script = `(async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ${REQUEST_TIMEOUT_MS});
    try {
      const response = await fetch(${JSON.stringify(url)}, {
        method: ${JSON.stringify(init.method)},
        credentials: 'include',
        cache: 'no-store',
        headers: ${init.body !== undefined ? "{ 'content-type': 'application/json' }" : '{}'},
        ${init.body !== undefined ? `body: ${JSON.stringify(JSON.stringify(init.body))},` : ''}
        signal: controller.signal
      });
      const text = await response.text();
      if (!text) return { status: response.status, body: null };
      try {
        return { status: response.status, body: JSON.parse(text) };
      } catch (error) {
        if (response.status < 200 || response.status >= 300) {
          return { status: response.status, body: text.slice(0, 200) };
        }
        return { status: 0, body: 'non_json_response_http_' + response.status + ': ' + String(error) };
      }
    } catch (error) {
      return { status: 0, body: String(error) };
    } finally {
      clearTimeout(timer);
    }
  })()`
  return (await win.webContents.executeJavaScript(script, true)) as FetchAnswer
}

/** The signed-in Nitorel user id, or null when signed out. */
export async function getNitorelAccount(): Promise<{ id: string; email: string } | null> {
  const answer = await bridgeFetch(AUTH_SESSION, { method: 'GET' })
  return parseNitorelAccountAnswer(answer)
}

function isWebUrl(url: string): boolean {
  return /^https?:\/\//i.test(url)
}

function localDateStamp(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

function scheduleQueueFlush(): void {
  if (getOfflineCaptureQueueCount() === 0) return
  void flushOfflineCaptureQueue(replayQueuedCapture, { force: true })
}

async function deliverToMarks(url: string, note: string): Promise<BridgeResult> {
  if (!isWebUrl(url)) return { ok: false, reason: 'failed', detail: 'not_a_web_page' }
  try {
    const account = await getNitorelAccount()
    if (!account) return { ok: false, reason: 'signed-out' }
    const answer = await bridgeFetch(
      `${MARKS_CAPTURE}?${new URLSearchParams({ account: account.id })}`,
      {
        method: 'POST',
        body: { url: url.trim().slice(0, TEXT_MAX), note: note.trim().slice(0, TEXT_MAX) }
      }
    )
    if (answer.status === 401) return { ok: false, reason: 'signed-out' }
    const status = (answer.body as { status?: unknown } | null)?.status
    if (
      answer.status >= 200 &&
      answer.status < 300 &&
      (status === 'saved' || status === 'duplicate')
    )
      return { ok: true, status }
    return { ok: false, reason: 'failed', detail: `http_${answer.status}` }
  } catch (err) {
    log.error('saveToMarks failed', err)
    return { ok: false, reason: 'failed', detail: String(err) }
  }
}

/** Saves a link into the Marks inbox (server de-duplicates by URL). */
export async function saveToMarks(url: string, note = ''): Promise<BridgeResult> {
  if (!isWebUrl(url)) return { ok: false, reason: 'failed', detail: 'not_a_web_page' }
  const cleanUrl = url.trim().slice(0, TEXT_MAX)
  const cleanNote = note.trim().slice(0, TEXT_MAX)
  const result = await deliverToMarks(cleanUrl, cleanNote)
  if (result.ok) {
    scheduleQueueFlush()
    return result
  }
  if (result.reason === 'failed' && isTransientCaptureError(result.detail)) {
    enqueueOfflineCapture({ kind: 'marks', url: cleanUrl, note: cleanNote }, result.detail)
    return { ok: true, status: 'queued' }
  }
  return result
}

async function deliverToDump(clean: string, operationId: string): Promise<BridgeResult> {
  if (!clean) return { ok: false, reason: 'failed', detail: 'empty' }
  try {
    const account = await getNitorelAccount()
    if (!account) return { ok: false, reason: 'signed-out' }
    const answer = await bridgeFetch(
      `${DUMP_CAPTURE}?${new URLSearchParams({ account: account.id })}`,
      { method: 'POST', body: { text: clean, operation_id: operationId } }
    )
    if (answer.status === 401) return { ok: false, reason: 'signed-out' }
    if (answer.status >= 200 && answer.status < 300) return { ok: true, status: 'saved' }
    return { ok: false, reason: 'failed', detail: `http_${answer.status}` }
  } catch (err) {
    log.error('sendToDump failed', err)
    return { ok: false, reason: 'failed', detail: String(err) }
  }
}

/** Fetches the signed-in user's Dump list names (no note bodies) for quick-add selection. */
export async function getDumpCaptureOptions(): Promise<
  { ok: true; lists: string[] } | { ok: false; reason: 'signed-out' | 'failed' }
> {
  try {
    const account = await getNitorelAccount()
    if (!account) return { ok: false, reason: 'signed-out' }
    const answer = await bridgeFetch(
      `${DUMP_CAPTURE}?${new URLSearchParams({ account: account.id })}`,
      { method: 'GET' }
    )
    if (answer.status === 401 || answer.status === 409) return { ok: false, reason: 'signed-out' }
    if (answer.status !== 200) return { ok: false, reason: 'failed' }
    return { ok: true, lists: parseDumpCaptureLists(answer.body) }
  } catch (err) {
    log.error('getDumpCaptureOptions failed', err)
    return { ok: false, reason: 'failed' }
  }
}

/** The shared Dump lists of the signed-in user. */
export async function getDumpSharedLists(): Promise<
  { ok: true; lists: DumpSharedList[] } | { ok: false; reason: 'signed-out' | 'failed' }
> {
  try {
    const account = await getNitorelAccount()
    if (!account) return { ok: false, reason: 'signed-out' }
    const answer = await bridgeFetch(
      `${DUMP_SHARED}?${new URLSearchParams({ account: account.id })}`,
      { method: 'GET' }
    )
    if (answer.status === 401 || answer.status === 409) return { ok: false, reason: 'signed-out' }
    if (answer.status !== 200) return { ok: false, reason: 'failed' }
    return { ok: true, lists: parseDumpSharedLists(answer.body) }
  } catch (err) {
    log.error('getDumpSharedLists failed', err)
    return { ok: false, reason: 'failed' }
  }
}

const isGone = (answer: FetchAnswer) =>
  answer.status === 404 && (answer.body as { error?: unknown } | null)?.error === 'not_found'

/**
 * Reads the notes of one Dump list (empty name: the inbox) or of one shared list. The server
 * answers 30 at most. With `known` it may answer that nothing changed since that revision.
 */
export async function getDumpNotes(input: {
  list: string
  shared?: string
  known?: string
}): Promise<
  | { ok: true; revision: string | null; count: number; notes: DumpNote[]; name?: string }
  | { ok: true; unchanged: true }
  | { ok: false; reason: 'signed-out' | 'gone' | 'failed' }
> {
  try {
    const account = await getNitorelAccount()
    if (!account) return { ok: false, reason: 'signed-out' }
    const params = new URLSearchParams({
      account: account.id,
      ...(input.shared ? { id: input.shared } : { list: input.list }),
      ...(input.known ? { known: input.known } : {})
    })
    const answer = await bridgeFetch(`${input.shared ? DUMP_SHARED : DUMP_NOTES}?${params}`, {
      method: 'GET'
    })
    if (answer.status === 401 || answer.status === 409) return { ok: false, reason: 'signed-out' }
    if (input.shared && isGone(answer)) return { ok: false, reason: 'gone' }
    if (answer.status !== 200) return { ok: false, reason: 'failed' }
    if (isUnchangedDumpAnswer(answer.body, input.known)) return { ok: true, unchanged: true }
    const parsed = parseDumpNotes(answer.body, input.shared ? '' : input.list)
    if (!parsed) return { ok: false, reason: 'failed' }
    // The owner can rename a shared list, so its name comes with every read.
    const name = input.shared ? (answer.body as { name?: unknown }).name : undefined
    return { ok: true, ...parsed, ...(typeof name === 'string' ? { name } : {}) }
  } catch (err) {
    log.error('getDumpNotes failed', err)
    return { ok: false, reason: 'failed' }
  }
}

/** Ticks a Dump note off in its list, or back on. A stale revision answers 'conflict'. */
export async function setDumpNoteDone(input: {
  list: string
  shared?: string
  id: string
  done: boolean
  revision: string
}): Promise<'ok' | 'conflict' | 'signed-out' | 'failed'> {
  try {
    const account = await getNitorelAccount()
    if (!account) return 'signed-out'
    const answer = input.shared
      ? await bridgeFetch(
          `${DUMP_SHARED}?${new URLSearchParams({ account: account.id, id: input.shared })}`,
          { method: 'POST', body: { action: 'done', note: input.id, done: input.done } }
        )
      : await bridgeFetch(`${DUMP_NOTES}?${new URLSearchParams({ account: account.id })}`, {
          method: 'POST',
          body: {
            action: 'done',
            id: input.id,
            done: input.done,
            list: input.list,
            revision: input.revision
          }
        })
    if (answer.status === 401) return 'signed-out'
    // A note or list that is gone reads like a conflict: the card reloads and shows it.
    if (answer.status === 409 || isGone(answer)) return 'conflict'
    return answer.status === 200 ? 'ok' : 'failed'
  } catch (err) {
    log.error('setDumpNoteDone failed', err)
    return 'failed'
  }
}

/** Adds a note to a shared list. The caller picks its id, so a retry cannot add it twice. */
export async function addDumpSharedNote(input: {
  shared: string
  id: string
  text: string
}): Promise<'ok' | 'signed-out' | 'failed'> {
  const text = input.text.trim().slice(0, DUMP_CAPTURE_TEXT_MAX)
  if (!text) return 'failed'
  try {
    const account = await getNitorelAccount()
    if (!account) return 'signed-out'
    const answer = await bridgeFetch(
      `${DUMP_SHARED}?${new URLSearchParams({ account: account.id, id: input.shared })}`,
      { method: 'POST', body: { action: 'add', note: input.id, text } }
    )
    if (answer.status === 401) return 'signed-out'
    return answer.status === 200 ? 'ok' : 'failed'
  } catch (err) {
    log.error('addDumpSharedNote failed', err)
    return 'failed'
  }
}

/** Appends a note to the Dump inbox (or a specific [[list]]) with a fresh operation id. */
export async function sendToDump(text: string, list?: string): Promise<BridgeResult> {
  const clean = formatDumpCaptureText(text, list)
  if (!clean) return { ok: false, reason: 'failed', detail: 'empty' }
  const operationId = `surf-${randomUUID()}`
  const result = await deliverToDump(clean, operationId)
  if (result.ok) {
    scheduleQueueFlush()
    return result
  }
  if (result.reason === 'failed' && isTransientCaptureError(result.detail)) {
    enqueueOfflineCapture({ kind: 'dump', text: clean, operationId }, result.detail)
    return { ok: true, status: 'queued' }
  }
  return result
}

async function deliverToDay(clean: string, date: string, entryId: string): Promise<BridgeResult> {
  if (!clean) return { ok: false, reason: 'failed', detail: 'empty' }
  try {
    const account = await getNitorelAccount()
    if (!account) return { ok: false, reason: 'signed-out' }
    const answer = await bridgeFetch(
      `${DAY_ENTRIES}?${new URLSearchParams({ account: account.id, date })}`,
      { method: 'POST', body: { id: entryId, action: 'create', text: clean, mood: null } }
    )
    if (answer.status === 401) return { ok: false, reason: 'signed-out' }
    if (answer.status >= 200 && answer.status < 300) return { ok: true, status: 'saved' }
    return { ok: false, reason: 'failed', detail: `http_${answer.status}` }
  } catch (err) {
    log.error('sendToDay failed', err)
    return { ok: false, reason: 'failed', detail: String(err) }
  }
}

/** Adds a new entry to today's Day log (local date). */
export async function sendToDay(text: string): Promise<BridgeResult> {
  const clean = text.trim().slice(0, DAY_TEXT_MAX)
  if (!clean) return { ok: false, reason: 'failed', detail: 'empty' }
  const date = localDateStamp()
  const entryId = randomUUID()
  const result = await deliverToDay(clean, date, entryId)
  if (result.ok) {
    scheduleQueueFlush()
    return result
  }
  if (result.reason === 'failed' && isTransientCaptureError(result.detail)) {
    enqueueOfflineCapture({ kind: 'day', text: clean, date, entryId }, result.detail)
    return { ok: true, status: 'queued' }
  }
  return result
}

/** Builds a Dump note from a selection: quote, then where it came from. */
export type MarksAgendaTask = {
  id: string
  project_id: string
  project: string
  title: string
  due_date: string | null
  done: boolean
}

export type MarksAgendaProject = { id: string; title: string }

export type MarksAgendaResult =
  | { ok: true; version: number; tasks: MarksAgendaTask[]; projects: MarksAgendaProject[] }
  | { ok: false; reason: 'signed-out' | 'disabled' | 'failed' }

const isDay = (v: unknown) => v === null || (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v))

/** Marks tasks of the signed-in user, for the sidebar agenda. */
export async function getMarksAgenda(): Promise<MarksAgendaResult> {
  try {
    const account = await getNitorelAccount()
    if (!account) return { ok: false, reason: 'signed-out' }
    const answer = await bridgeFetch(
      `${MARKS_PROJECTS}?${new URLSearchParams({ account: account.id })}`,
      { method: 'GET' }
    )
    if (answer.status === 401 || answer.status === 409) return { ok: false, reason: 'signed-out' }
    if (answer.status === 404) return { ok: false, reason: 'disabled' }
    const body = answer.body as { version?: unknown; projects?: unknown; tasks?: unknown } | null
    if (
      answer.status !== 200 ||
      !body ||
      !Number.isSafeInteger(body.version) ||
      !Array.isArray(body.projects) ||
      !Array.isArray(body.tasks)
    )
      return { ok: false, reason: 'failed' }

    const projects = new Map<string, string>()
    // Projects a task can be added to: the server refuses archived ones, finished ones are skipped.
    const openProjects: MarksAgendaProject[] = []
    for (const p of body.projects as Array<Record<string, unknown>>) {
      if (!p || typeof p.id !== 'string' || typeof p.title !== 'string') continue
      projects.set(p.id, p.title)
      if (p.status !== 'archived' && p.status !== 'done')
        openProjects.push({ id: p.id, title: p.title })
    }
    const tasks: MarksAgendaTask[] = []
    for (const t of body.tasks as Array<Record<string, unknown>>) {
      if (
        !t ||
        typeof t.id !== 'string' ||
        typeof t.project_id !== 'string' ||
        typeof t.title !== 'string' ||
        typeof t.done !== 'boolean' ||
        !isDay(t.due_date)
      )
        continue
      tasks.push({
        id: t.id,
        project_id: t.project_id,
        project: projects.get(t.project_id) ?? '',
        title: t.title,
        due_date: (t.due_date as string | null) ?? null,
        done: t.done
      })
    }
    return { ok: true, version: body.version as number, tasks, projects: openProjects }
  } catch (err) {
    log.error('getMarksAgenda failed', err)
    return { ok: false, reason: 'failed' }
  }
}

/** Marks a Marks task done or not done. A stale version answers 'conflict'. */
export async function setMarksTaskDone(input: {
  version: number
  project_id: string
  id: string
  done: boolean
}): Promise<'ok' | 'conflict' | 'signed-out' | 'failed'> {
  try {
    const account = await getNitorelAccount()
    if (!account) return 'signed-out'
    const answer = await bridgeFetch(
      `${MARKS_PROJECTS}?${new URLSearchParams({ account: account.id })}`,
      {
        method: 'POST',
        body: {
          action: 'set_task_done',
          project_id: input.project_id,
          id: input.id,
          done: input.done,
          version: input.version
        }
      }
    )
    if (answer.status === 409) return 'conflict'
    if (answer.status === 401) return 'signed-out'
    const ok = (answer.body as { ok?: unknown } | null)?.ok === true
    return answer.status >= 200 && answer.status < 300 && ok ? 'ok' : 'failed'
  } catch (err) {
    log.error('setMarksTaskDone failed', err)
    return 'failed'
  }
}

export const MARKS_TASK_TITLE_MAX = 300

/** Creates an active Marks project. A stale version answers 'conflict'; free-plan cap answers 'plan-limit'. */
export async function createMarksProject(input: {
  version: number
  title: string
  due_date: string | null
}): Promise<'ok' | 'conflict' | 'plan-limit' | 'signed-out' | 'failed'> {
  try {
    const account = await getNitorelAccount()
    if (!account) return 'signed-out'
    const answer = await bridgeFetch(
      `${MARKS_PROJECTS}?${new URLSearchParams({ account: account.id })}`,
      {
        method: 'POST',
        body: {
          action: 'create_project',
          title: input.title,
          due_date: input.due_date,
          version: input.version
        }
      }
    )
    if (answer.status === 409) return 'conflict'
    if (
      answer.status === 403 &&
      (answer.body as { error?: unknown } | null)?.error === 'plan_limit'
    ) {
      return 'plan-limit'
    }
    if (answer.status === 401) return 'signed-out'
    const ok = (answer.body as { ok?: unknown } | null)?.ok === true
    return answer.status >= 200 && answer.status < 300 && ok ? 'ok' : 'failed'
  } catch (err) {
    log.error('createMarksProject failed', err)
    return 'failed'
  }
}

/** Adds a task to a Marks project. A stale version answers 'conflict'. */
export async function createMarksTask(input: {
  version: number
  project_id: string
  title: string
  due_date: string | null
}): Promise<'ok' | 'conflict' | 'signed-out' | 'failed'> {
  try {
    const account = await getNitorelAccount()
    if (!account) return 'signed-out'
    const answer = await bridgeFetch(
      `${MARKS_PROJECTS}?${new URLSearchParams({ account: account.id })}`,
      {
        method: 'POST',
        body: {
          action: 'create_task',
          project_id: input.project_id,
          title: input.title,
          due_date: input.due_date,
          version: input.version
        }
      }
    )
    if (answer.status === 409) return 'conflict'
    if (answer.status === 401) return 'signed-out'
    const ok = (answer.body as { ok?: unknown } | null)?.ok === true
    return answer.status >= 200 && answer.status < 300 && ok ? 'ok' : 'failed'
  } catch (err) {
    log.error('createMarksTask failed', err)
    return 'failed'
  }
}

export function selectionNote(selection: string, title: string, url: string): string {
  const source = [title.trim(), isWebUrl(url) ? url : ''].filter(Boolean).join(' · ')
  const tail = source ? `\n\nKaynak: ${source}` : ''
  const room = Math.max(0, TEXT_MAX - tail.length - 2)
  const quote = selection.trim().slice(0, room)
  return `> ${quote.replace(/\n/g, '\n> ')}${tail}`.slice(0, TEXT_MAX)
}

/** Reads real Marks collections & active bookmarks for the Araştırma Masası shelf. */
export async function getMarksLibrary(opts?: {
  collection?: string
  q?: string
  offset?: number
}): Promise<MarksLibraryResult> {
  try {
    const account = await getNitorelAccount()
    if (!account) return { ok: false, reason: 'signed-out' }
    const params = new URLSearchParams({
      account: account.id,
      collection: opts?.collection || '*',
      view: 'active',
      offset: String(Math.max(0, Math.floor(opts?.offset ?? 0)))
    })
    if (opts?.q?.trim()) params.set('q', opts.q.trim().slice(0, 200))
    const answer = await bridgeFetch(`${MARKS_LIBRARY}?${params}`, { method: 'GET' })
    return parseMarksLibraryResponse(answer.status, answer.body)
  } catch (err) {
    log.error('getMarksLibrary failed', err)
    return { ok: false, reason: 'failed', detail: String(err) }
  }
}

/** Creates a real Marks collection (or subfolder via `parentId`) in the user's Marks library. */
export async function createMarksCollection(input: {
  revision: number
  name: string
  parentId?: string | null
  color?: string
}): Promise<MarksCollectionCreateResult> {
  const cleanName = input.name.trim().slice(0, 80)
  if (!cleanName) return { ok: false, reason: 'failed', detail: 'empty_name' }
  const parentId =
    typeof input.parentId === 'string' && input.parentId.trim() ? input.parentId.trim() : null
  const color = normalizeMarksCollectionColor(input.color)
  try {
    const account = await getNitorelAccount()
    if (!account) return { ok: false, reason: 'signed-out' }
    const currentLib = await getMarksLibrary({ collection: '*', offset: 0 })
    if (currentLib.ok && hasDuplicateCollectionName(currentLib.collections, cleanName, parentId)) {
      return { ok: false, reason: 'failed', detail: 'duplicate_name' }
    }
    const revisionToUse = currentLib.ok ? currentLib.revision : input.revision
    const answer = await bridgeFetch(
      `${MARKS_LIBRARY}?${new URLSearchParams({ account: account.id })}`,
      {
        method: 'POST',
        body: {
          action: 'create_collection',
          revision: revisionToUse,
          name: cleanName,
          parentId,
          color
        }
      }
    )
    if (answer.status === 401) return { ok: false, reason: 'signed-out' }
    if (answer.status === 409) return { ok: false, reason: 'conflict' }
    const body = answer.body as { ok?: unknown; revision?: unknown } | null
    if (answer.status >= 200 && answer.status < 300 && body?.ok === true) {
      return {
        ok: true,
        revision: Number.isSafeInteger(body.revision)
          ? (body.revision as number)
          : revisionToUse + 1
      }
    }
    return { ok: false, reason: 'failed', detail: `http_${answer.status}` }
  } catch (err) {
    log.error('createMarksCollection failed', err)
    return { ok: false, reason: 'failed', detail: String(err) }
  }
}

/** Renames, recolors, or reparents an existing Marks collection by permanent ID. */
export async function editMarksCollection(input: {
  revision: number
  id: string
  name: string
  parentId?: string | null
  color?: string
}): Promise<MarksCollectionCreateResult> {
  const id = input.id.trim()
  const cleanName = input.name.trim().slice(0, 80)
  if (!id || !cleanName) return { ok: false, reason: 'failed', detail: 'invalid_input' }
  const parentId =
    typeof input.parentId === 'string' && input.parentId.trim() ? input.parentId.trim() : null
  const color = normalizeMarksCollectionColor(input.color)
  try {
    const account = await getNitorelAccount()
    if (!account) return { ok: false, reason: 'signed-out' }
    const currentLib = await getMarksLibrary({ collection: '*', offset: 0 })
    if (
      currentLib.ok &&
      hasDuplicateCollectionName(currentLib.collections, cleanName, parentId, id)
    ) {
      return { ok: false, reason: 'failed', detail: 'duplicate_name' }
    }
    const revisionToUse = currentLib.ok ? currentLib.revision : input.revision
    const answer = await bridgeFetch(
      `${MARKS_LIBRARY}?${new URLSearchParams({ account: account.id })}`,
      {
        method: 'POST',
        body: {
          action: 'edit_collection',
          revision: revisionToUse,
          id,
          name: cleanName,
          parentId,
          color
        }
      }
    )
    if (answer.status === 401) return { ok: false, reason: 'signed-out' }
    if (answer.status === 409) return { ok: false, reason: 'conflict' }
    const body = answer.body as { ok?: unknown; revision?: unknown } | null
    if (answer.status >= 200 && answer.status < 300 && body?.ok === true) {
      return {
        ok: true,
        revision: Number.isSafeInteger(body.revision)
          ? (body.revision as number)
          : revisionToUse + 1
      }
    }
    return { ok: false, reason: 'failed', detail: `http_${answer.status}` }
  } catch (err) {
    log.error('editMarksCollection failed', err)
    return { ok: false, reason: 'failed', detail: String(err) }
  }
}

async function deliverSelectionToDump(
  input: SelectionDumpSaveInput,
  opKey: string
): Promise<BridgeResult> {
  const note = selectionNote(input.quote, input.title, input.url)
  if (!note) return { ok: false, reason: 'failed', detail: 'empty' }
  try {
    const account = await getNitorelAccount()
    if (!account) return { ok: false, reason: 'signed-out' }
    const answer = await bridgeFetch(
      `${DUMP_CAPTURE}?${new URLSearchParams({ account: account.id })}`,
      { method: 'POST', body: { text: note, operation_id: `surf-sel-${opKey}` } }
    )
    if (answer.status === 401) return { ok: false, reason: 'signed-out' }
    if (answer.status >= 200 && answer.status < 300) return { ok: true, status: 'saved' }
    return { ok: false, reason: 'failed', detail: `http_${answer.status}` }
  } catch (err) {
    log.error('sendSelectionToDump failed', err)
    return { ok: false, reason: 'failed', detail: String(err) }
  }
}

/** Sends a web text selection directly to Dump (never writes to a Marks notebook). */
export async function sendSelectionToDump(input: SelectionDumpSaveInput): Promise<BridgeResult> {
  const note = selectionNote(input.quote, input.title, input.url)
  if (!note) return { ok: false, reason: 'failed', detail: 'empty' }
  const opKey = input.operationId?.trim() || randomUUID()
  return dumpSelectionDedup.run(opKey, async () => {
    const result = await deliverSelectionToDump(input, opKey)
    if (result.ok) {
      scheduleQueueFlush()
      return result
    }
    if (result.reason === 'failed' && isTransientCaptureError(result.detail)) {
      enqueueOfflineCapture(
        {
          kind: 'selection-dump',
          quote: input.quote,
          title: input.title,
          url: input.url,
          operationId: opKey
        },
        result.detail
      )
      return { ok: true, status: 'queued' }
    }
    return result
  })
}

/**
 * Saves a web text selection with source and optional comment to Marks.
 * When `collectionId` is a real Marks collection ID, assigns the bookmark to that exact
 * collection via `/api/marks/one/library` (`edit_bookmark`), preserving existing notes on duplicate URLs.
 * Never claims a collection save unless the server explicitly confirms it.
 */
async function deliverSelectionToMarks(
  input: SelectionMarksSaveInput
): Promise<SelectionMarksSaveResult> {
  const cleanUrl = input.url.trim()
  if (!isWebUrl(cleanUrl)) return { ok: false, reason: 'failed', detail: 'not_a_web_page' }
  const formattedNote = formatSelectionMarksNote(input.quote, input.comment ?? '')
  if (!formattedNote) return { ok: false, reason: 'failed', detail: 'empty_quote' }
  const cleanTitle = (input.title || cleanUrl).trim().slice(0, MARKS_TITLE_MAX)
  const targetCollectionId =
    typeof input.collectionId === 'string' && input.collectionId.trim()
      ? input.collectionId.trim()
      : null

  try {
    const account = await getNitorelAccount()
    if (!account) return { ok: false, reason: 'signed-out' }

    const captureAnswer = await bridgeFetch(
      `${MARKS_CAPTURE}?${new URLSearchParams({ account: account.id })}`,
      {
        method: 'POST',
        body: {
          url: cleanUrl.slice(0, TEXT_MAX),
          title: cleanTitle,
          note: formattedNote
        }
      }
    )
    if (captureAnswer.status === 401) return { ok: false, reason: 'signed-out' }
    const captureBody = captureAnswer.body as { status?: unknown; id?: unknown } | null
    const captureStatus = captureBody?.status
    const bookmarkId = typeof captureBody?.id === 'string' ? captureBody.id : ''
    if (
      captureAnswer.status < 200 ||
      captureAnswer.status >= 300 ||
      (captureStatus !== 'saved' && captureStatus !== 'duplicate') ||
      !bookmarkId
    ) {
      return { ok: false, reason: 'failed', detail: `http_${captureAnswer.status}` }
    }

    // If saving straight to inbox on a brand-new bookmark, capture already stored the quote & title.
    if (!targetCollectionId && captureStatus === 'saved') {
      return {
        ok: true,
        status: 'saved',
        bookmarkId,
        targetKind: 'inbox',
        collectionId: null
      }
    }

    // Assign to the chosen Marks collection (by permanent ID) and/or append the quote on duplicate URLs.
    for (let attempt = 0; attempt < 2; attempt++) {
      const lib = await getMarksLibrary({ collection: '*', offset: 0 })
      if (!lib.ok) {
        if (captureStatus === 'duplicate') {
          return { ok: false, reason: 'failed', detail: 'quote_append_failed' }
        }
        if (targetCollectionId) {
          return {
            ok: true,
            status: captureStatus,
            bookmarkId,
            targetKind: 'inbox',
            collectionId: null,
            warning: 'collection_assign_failed'
          }
        }
        return {
          ok: true,
          status: captureStatus,
          bookmarkId,
          targetKind: 'inbox',
          collectionId: null
        }
      }

      const matchedCollection = targetCollectionId
        ? (lib.collections.find((c) => c.id === targetCollectionId) ?? null)
        : null
      if (targetCollectionId && !matchedCollection) {
        return {
          ok: true,
          status: captureStatus,
          bookmarkId,
          targetKind: 'inbox',
          collectionId: null,
          warning: 'collection_assign_failed'
        }
      }

      const existing = lib.items.find((item) => item.id === bookmarkId)
      const nextTitle = (existing?.title || cleanTitle).trim().slice(0, MARKS_TITLE_MAX)
      const nextNote = existing
        ? mergeSelectionIntoExistingNote(existing.note, formattedNote)
        : formattedNote
      const nextCollectionId = matchedCollection
        ? matchedCollection.id
        : (existing?.collectionId ?? null)

      const editAnswer = await bridgeFetch(
        `${MARKS_LIBRARY}?${new URLSearchParams({ account: account.id })}`,
        {
          method: 'POST',
          body: {
            action: 'edit_bookmark',
            revision: lib.revision,
            id: bookmarkId,
            title: nextTitle,
            note: nextNote,
            collectionId: nextCollectionId
          }
        }
      )
      if (editAnswer.status === 409 && attempt === 0) continue
      const editOk =
        editAnswer.status >= 200 &&
        editAnswer.status < 300 &&
        (editAnswer.body as { ok?: unknown } | null)?.ok === true
      if (editOk) {
        if (matchedCollection) {
          // Read back from the target collection to prove BOTH the link AND the quote landed there.
          const verifyLib = await getMarksLibrary({
            collection: matchedCollection.id,
            offset: 0
          })
          const verified =
            verifyLib.ok &&
            verifyBookmarkHasQuoteInCollection(
              verifyLib.items,
              bookmarkId,
              matchedCollection.id,
              input.quote
            )
          if (verified) {
            return {
              ok: true,
              status: captureStatus,
              bookmarkId,
              targetKind: 'collection',
              collectionId: matchedCollection.id,
              collectionName: matchedCollection.name
            }
          }
          if (captureStatus === 'duplicate') {
            return { ok: false, reason: 'failed', detail: 'quote_verify_failed' }
          }
          return {
            ok: true,
            status: captureStatus,
            bookmarkId,
            targetKind: 'inbox',
            collectionId: null,
            warning: 'collection_assign_failed'
          }
        }
        return {
          ok: true,
          status: captureStatus,
          bookmarkId,
          targetKind: 'inbox',
          collectionId: null
        }
      }
      break
    }

    if (captureStatus === 'duplicate') {
      return { ok: false, reason: 'failed', detail: 'quote_append_failed' }
    }
    return {
      ok: true,
      status: captureStatus,
      bookmarkId,
      targetKind: 'inbox',
      collectionId: null,
      ...(targetCollectionId ? { warning: 'collection_assign_failed' as const } : {})
    }
  } catch (err) {
    log.error('saveSelectionToMarks failed', err)
    return { ok: false, reason: 'failed', detail: String(err) }
  }
}

export async function saveSelectionToMarks(
  input: SelectionMarksSaveInput
): Promise<SelectionMarksSaveResult> {
  const cleanUrl = input.url.trim()
  if (!isWebUrl(cleanUrl)) return { ok: false, reason: 'failed', detail: 'not_a_web_page' }
  const formattedNote = formatSelectionMarksNote(input.quote, input.comment ?? '')
  if (!formattedNote) return { ok: false, reason: 'failed', detail: 'empty_quote' }
  const targetCollectionId =
    typeof input.collectionId === 'string' && input.collectionId.trim()
      ? input.collectionId.trim()
      : null
  const opKey = input.operationId?.trim() || randomUUID()

  return marksSelectionDedup.run(opKey, async () => {
    const result = await deliverSelectionToMarks(input)
    if (result.ok) {
      scheduleQueueFlush()
      return result
    }
    if (result.reason === 'failed' && isTransientCaptureError(result.detail)) {
      enqueueOfflineCapture(
        {
          kind: 'selection-marks',
          quote: input.quote,
          title: input.title,
          url: cleanUrl,
          comment: input.comment ?? '',
          collectionId: targetCollectionId,
          operationId: opKey
        },
        result.detail
      )
      return {
        ok: true,
        status: 'queued',
        bookmarkId: '',
        targetKind: targetCollectionId ? 'collection' : 'inbox',
        collectionId: targetCollectionId
      }
    }
    return result
  })
}

async function deliverLinkToMarksCollection(input: {
  url: string
  title?: string
  note?: string
  collectionId: string
}): Promise<SelectionMarksSaveResult> {
  const cleanUrl = input.url.trim()
  if (!isWebUrl(cleanUrl)) return { ok: false, reason: 'failed', detail: 'not_a_web_page' }
  const targetCollectionId = input.collectionId.trim()
  if (!targetCollectionId) return { ok: false, reason: 'failed', detail: 'missing_collection' }
  const cleanTitle = (input.title || cleanUrl).trim().slice(0, MARKS_TITLE_MAX)
  const cleanNote = (input.note || '').trim().slice(0, TEXT_MAX)

  try {
    const account = await getNitorelAccount()
    if (!account) return { ok: false, reason: 'signed-out' }

    const captureAnswer = await bridgeFetch(
      `${MARKS_CAPTURE}?${new URLSearchParams({ account: account.id })}`,
      {
        method: 'POST',
        body: {
          url: cleanUrl.slice(0, TEXT_MAX),
          title: cleanTitle,
          note: cleanNote
        }
      }
    )
    if (captureAnswer.status === 401) return { ok: false, reason: 'signed-out' }
    const captureBody = captureAnswer.body as { status?: unknown; id?: unknown } | null
    const captureStatus = captureBody?.status
    const bookmarkId = typeof captureBody?.id === 'string' ? captureBody.id : ''
    if (
      captureAnswer.status < 200 ||
      captureAnswer.status >= 300 ||
      (captureStatus !== 'saved' && captureStatus !== 'duplicate') ||
      !bookmarkId
    ) {
      return { ok: false, reason: 'failed', detail: `http_${captureAnswer.status}` }
    }

    for (let attempt = 0; attempt < 2; attempt++) {
      const lib = await getMarksLibrary({ collection: '*', offset: 0 })
      if (!lib.ok) {
        return {
          ok: true,
          status: captureStatus,
          bookmarkId,
          targetKind: 'inbox',
          collectionId: null,
          warning: 'collection_assign_failed'
        }
      }

      const matchedCollection = lib.collections.find((c) => c.id === targetCollectionId) ?? null
      if (!matchedCollection) {
        return {
          ok: true,
          status: captureStatus,
          bookmarkId,
          targetKind: 'inbox',
          collectionId: null,
          warning: 'collection_assign_failed'
        }
      }

      const existing = lib.items.find((item) => item.id === bookmarkId)
      const nextTitle = (input.title?.trim() || existing?.title || cleanTitle).slice(
        0,
        MARKS_TITLE_MAX
      )
      const nextNote = existing
        ? cleanNote
          ? mergeSelectionIntoExistingNote(existing.note, cleanNote)
          : existing.note
        : cleanNote

      const editAnswer = await bridgeFetch(
        `${MARKS_LIBRARY}?${new URLSearchParams({ account: account.id })}`,
        {
          method: 'POST',
          body: {
            action: 'edit_bookmark',
            revision: lib.revision,
            id: bookmarkId,
            title: nextTitle,
            note: nextNote,
            collectionId: matchedCollection.id
          }
        }
      )
      if (editAnswer.status === 409 && attempt === 0) continue
      const editOk =
        editAnswer.status >= 200 &&
        editAnswer.status < 300 &&
        (editAnswer.body as { ok?: unknown } | null)?.ok === true
      if (editOk) {
        return {
          ok: true,
          status: captureStatus,
          bookmarkId,
          targetKind: 'collection',
          collectionId: matchedCollection.id,
          collectionName: matchedCollection.name
        }
      }
      break
    }

    return {
      ok: true,
      status: captureStatus,
      bookmarkId,
      targetKind: 'inbox',
      collectionId: null,
      warning: 'collection_assign_failed'
    }
  } catch (err) {
    log.error('saveLinkToMarksCollection failed', err)
    return { ok: false, reason: 'failed', detail: String(err) }
  }
}

/**
 * Saves a web URL directly into a specific authorized Marks collection (by permanent collection ID).
 * Preserves existing notes when the URL is already in Marks, and verifies the collection assignment.
 */
export async function saveLinkToMarksCollection(input: {
  url: string
  title?: string
  note?: string
  collectionId: string
}): Promise<SelectionMarksSaveResult> {
  const cleanUrl = input.url.trim()
  if (!isWebUrl(cleanUrl)) return { ok: false, reason: 'failed', detail: 'not_a_web_page' }
  const targetCollectionId = input.collectionId.trim()
  if (!targetCollectionId) return { ok: false, reason: 'failed', detail: 'missing_collection' }
  const result = await deliverLinkToMarksCollection(input)
  if (result.ok) {
    scheduleQueueFlush()
    return result
  }
  if (result.reason === 'failed' && isTransientCaptureError(result.detail)) {
    enqueueOfflineCapture(
      {
        kind: 'marks-collection',
        url: cleanUrl,
        title: (input.title || cleanUrl).trim().slice(0, MARKS_TITLE_MAX),
        note: (input.note || '').trim().slice(0, TEXT_MAX),
        collectionId: targetCollectionId
      },
      result.detail
    )
    return {
      ok: true,
      status: 'queued',
      bookmarkId: '',
      targetKind: 'collection',
      collectionId: targetCollectionId
    }
  }
  return result
}

function toFlushOutcome(result: BridgeResult | SelectionMarksSaveResult): FlushStepOutcome {
  if (result.ok) return { status: 'ok' }
  if (result.reason === 'signed-out') return { status: 'signed-out' }
  if (isTransientCaptureError(result.detail)) {
    return { status: 'retry', detail: result.detail ?? 'transient_failure' }
  }
  return { status: 'drop', detail: result.detail ?? 'permanent_failure' }
}

async function replayQueuedCapture(payload: QueuedCapturePayload): Promise<FlushStepOutcome> {
  switch (payload.kind) {
    case 'dump':
      return toFlushOutcome(await deliverToDump(payload.text, payload.operationId))
    case 'day':
      return toFlushOutcome(await deliverToDay(payload.text, payload.date, payload.entryId))
    case 'marks':
      return toFlushOutcome(await deliverToMarks(payload.url, payload.note))
    case 'selection-dump':
      return toFlushOutcome(
        await deliverSelectionToDump(
          {
            quote: payload.quote,
            title: payload.title,
            url: payload.url,
            operationId: payload.operationId
          },
          payload.operationId
        )
      )
    case 'selection-marks':
      return toFlushOutcome(
        await deliverSelectionToMarks({
          quote: payload.quote,
          title: payload.title,
          url: payload.url,
          comment: payload.comment,
          collectionId: payload.collectionId,
          operationId: payload.operationId
        })
      )
    case 'marks-collection':
      return toFlushOutcome(
        await deliverLinkToMarksCollection({
          url: payload.url,
          title: payload.title,
          note: payload.note,
          collectionId: payload.collectionId
        })
      )
  }
}

export function startNitorelCaptureQueueFlusher(): void {
  startOfflineCaptureFlusher(replayQueuedCapture)
}

export function stopNitorelCaptureQueueFlusher(): void {
  stopOfflineCaptureFlusher()
}

export function notifyResult(
  target: 'Marks' | 'Dump',
  result: BridgeResult,
  openProfile: () => void
): void {
  let title: string
  let body: string
  if (result.ok) {
    title = `Nitorel ${target}`
    body =
      result.status === 'duplicate'
        ? pickLang('Bu bağlantı zaten kayıtlı.', 'This link is already saved.')
        : result.status === 'queued'
          ? pickLang(
              'Çevrimdışı kuyruğa alındı; bağlantı gelince gönderilecek.',
              'Queued offline; will be sent once back online.'
            )
          : pickLang('Kaydedildi.', 'Saved.')
  } else if (result.reason === 'signed-out') {
    title = pickLang('Nitorel oturumu yok', 'Not signed in to Nitorel')
    body = pickLang(
      'nitorel.com/profil açılıyor: giriş yapıp tekrar dene.',
      'Opening nitorel.com/profil: sign in and try again.'
    )
    openProfile()
  } else {
    title = pickLang(`Nitorel ${target}: kaydedilemedi`, `Nitorel ${target}: could not save`)
    body = result.detail
      ? pickLang(`Hata: ${result.detail}`, `Error: ${result.detail}`)
      : pickLang('Bağlantı kurulamadı.', 'Could not connect.')
  }
  if (Notification.isSupported()) new Notification({ title, body, silent: true }).show()
  log.log(title, body)
}
