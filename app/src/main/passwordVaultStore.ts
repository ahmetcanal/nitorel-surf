import { app, clipboard, safeStorage } from 'electron'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { pickLang } from '@deta/utils/i18n'
import {
  PASSWORD_VAULT_VERSION,
  decryptVaultExport,
  defaultPasswordVaultSnapshot,
  deletePasswordEntry,
  encryptVaultExport,
  findEntriesForOrigin,
  generateStrongPassword,
  markPasswordUsed,
  mergeImportedPasswords,
  normalizeVaultOrigin,
  parsePasswordsCsv,
  sanitizePasswordVaultSnapshot,
  toPublicEntry,
  upsertPasswordEntry,
  type PasswordVaultEntry,
  type PasswordVaultImportSummary,
  type PasswordVaultPublicEntry,
  type PasswordVaultSnapshot
} from './passwordVaultPolicy'

const VAULT_FILENAME = 'nitorel-passwords.vault'
const MAGIC_HEADER = Buffer.from('NSV1', 'ascii')
const PROMPT_TTL_MS = 90_000
const CLIPBOARD_CLEAR_MS = 30_000

export interface PasswordVaultStatus {
  encryptionAvailable: boolean
  backendLabel: string
  count: number
}

export interface PendingSavePromptInfo {
  promptId: string
  origin: string
  hostname: string
  username: string
  isUpdate: boolean
}

interface PendingSavePromptRecord {
  promptId: string
  origin: string
  username: string
  password: string
  webContentsId: number
  expiresAt: number
}

let cachedSnapshot: PasswordVaultSnapshot | null = null
let writeQueue: Promise<unknown> = Promise.resolve()
const pendingPrompts = new Map<string, PendingSavePromptRecord>()
let clipboardClearTimer: ReturnType<typeof setTimeout> | null = null
let lastCopiedSecret: string | null = null

function getVaultPath(): string {
  return path.join(app.getPath('userData'), VAULT_FILENAME)
}

function getEncryptionBackendLabel(): string {
  if (!safeStorage.isEncryptionAvailable()) return pickLang('Kullanılamıyor', 'Unavailable')
  if (process.platform === 'win32') return 'Windows DPAPI'
  if (process.platform === 'darwin') return 'macOS Keychain'
  try {
    const backend = safeStorage.getSelectedStorageBackend?.()
    if (backend && backend !== 'basic_text') return `Linux (${backend})`
  } catch {
    // ignore
  }
  return 'Linux libsecret'
}

function assertEncryptionReady(): void {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error(
      pickLang(
        'Sistem anahtarlığı (libsecret / Windows DPAPI / Keychain) kullanılamıyor; şifreler düz metin kaydedilmez.',
        'System keyring (libsecret / Windows DPAPI / Keychain) is unavailable; passwords are never stored in plain text.'
      )
    )
  }
}

async function readVaultFromDisk(): Promise<PasswordVaultSnapshot> {
  if (cachedSnapshot) return cachedSnapshot
  const filePath = getVaultPath()
  let raw: Buffer
  try {
    raw = await fs.readFile(filePath)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    cachedSnapshot = defaultPasswordVaultSnapshot()
    return cachedSnapshot
  }

  assertEncryptionReady()
  if (
    raw.length <= MAGIC_HEADER.length ||
    !raw.subarray(0, MAGIC_HEADER.length).equals(MAGIC_HEADER)
  ) {
    throw new Error(
      pickLang('Şifre kasası dosyası geçersiz biçimde.', 'Password vault file format is invalid.')
    )
  }
  const encrypted = raw.subarray(MAGIC_HEADER.length)
  const json = safeStorage.decryptString(encrypted)
  cachedSnapshot = sanitizePasswordVaultSnapshot(JSON.parse(json))
  return cachedSnapshot
}

async function writeVaultToDisk(snapshot: PasswordVaultSnapshot): Promise<void> {
  assertEncryptionReady()
  const filePath = getVaultPath()
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  const encrypted = safeStorage.encryptString(JSON.stringify(snapshot))
  const payload = Buffer.concat([MAGIC_HEADER, encrypted])
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`
  await fs.writeFile(tmpPath, payload, { mode: 0o600 })
  await fs.rename(tmpPath, filePath)
  cachedSnapshot = snapshot
}

function enqueueWrite<T>(fn: () => Promise<T>): Promise<T> {
  const task = writeQueue.then(fn)
  writeQueue = task.catch(() => {})
  return task
}

export async function getPasswordVaultStatus(): Promise<PasswordVaultStatus> {
  const encryptionAvailable = safeStorage.isEncryptionAvailable()
  let count = 0
  if (encryptionAvailable) {
    try {
      const snap = await readVaultFromDisk()
      count = snap.entries.length
    } catch {
      count = 0
    }
  }
  return {
    encryptionAvailable,
    backendLabel: getEncryptionBackendLabel(),
    count
  }
}

export async function listPublicPasswordEntries(): Promise<PasswordVaultPublicEntry[]> {
  if (!safeStorage.isEncryptionAvailable()) return []
  const snap = await readVaultFromDisk()
  return snap.entries
    .slice()
    .sort((a, b) => a.origin.localeCompare(b.origin) || a.username.localeCompare(b.username))
    .map((entry) => toPublicEntry(entry, 'local'))
}

export async function getPasswordEntriesForOrigin(pageUrl: string): Promise<PasswordVaultEntry[]> {
  if (!safeStorage.isEncryptionAvailable()) return []
  const snap = await readVaultFromDisk()
  return findEntriesForOrigin(snap, pageUrl)
}

export async function revealPasswordById(id: string): Promise<string | null> {
  if (!safeStorage.isEncryptionAvailable()) return null
  const snap = await readVaultFromDisk()
  const entry = snap.entries.find((item) => item.id === id)
  return entry ? entry.password : null
}

export async function copyPasswordById(id: string): Promise<boolean> {
  const secret = await revealPasswordById(id)
  if (!secret) return false
  copySecretTemporarily(secret)
  return true
}

export function copySecretTemporarily(secret: string): void {
  clipboard.writeText(secret)
  lastCopiedSecret = secret
  if (clipboardClearTimer) clearTimeout(clipboardClearTimer)
  clipboardClearTimer = setTimeout(() => {
    try {
      if (lastCopiedSecret && clipboard.readText() === lastCopiedSecret) {
        clipboard.clear()
      }
    } catch {
      // ignore clipboard access issues on exit
    } finally {
      lastCopiedSecret = null
      clipboardClearTimer = null
    }
  }, CLIPBOARD_CLEAR_MS)
  clipboardClearTimer.unref?.()
}

export function savePasswordEntry(input: {
  id?: string
  origin: string
  username: string
  password: string
  title?: string
  note?: string
}): Promise<{ entry: PasswordVaultPublicEntry; status: 'added' | 'updated' }> {
  return enqueueWrite(async () => {
    const current = await readVaultFromDisk()
    const res = upsertPasswordEntry(current, input)
    await writeVaultToDisk(res.snapshot)
    return { entry: toPublicEntry(res.entry, 'local'), status: res.status }
  })
}

export function removePasswordEntry(id: string): Promise<boolean> {
  return enqueueWrite(async () => {
    const current = await readVaultFromDisk()
    const res = deletePasswordEntry(current, id)
    if (!res.removed) return false
    await writeVaultToDisk(res.snapshot)
    return true
  })
}

export function touchPasswordEntryUsed(id: string): Promise<void> {
  return enqueueWrite(async () => {
    if (!safeStorage.isEncryptionAvailable()) return
    const current = await readVaultFromDisk()
    const next = markPasswordUsed(current, id)
    if (next !== current) {
      await writeVaultToDisk(next)
    }
  })
}

export function importPasswordsFromCsvText(
  csvText: string
): Promise<Omit<PasswordVaultImportSummary, 'snapshot'>> {
  return enqueueWrite(async () => {
    const parsed = parsePasswordsCsv(csvText)
    const current = await readVaultFromDisk()
    const summary = mergeImportedPasswords(
      current,
      parsed.rows,
      parsed.skippedInvalid,
      parsed.format
    )
    if (summary.added > 0 || summary.updated > 0) {
      await writeVaultToDisk(summary.snapshot)
    }
    return {
      added: summary.added,
      updated: summary.updated,
      duplicatesSkipped: summary.duplicatesSkipped,
      skippedInvalid: summary.skippedInvalid,
      format: summary.format
    }
  })
}

export async function exportEncryptedPasswordVaultJson(passphrase: string): Promise<{
  json: string
  count: number
}> {
  const current = await readVaultFromDisk()
  const envelope = encryptVaultExport(current, passphrase)
  return {
    json: JSON.stringify(envelope, null, 2),
    count: current.entries.length
  }
}

export function importEncryptedPasswordVaultJson(
  rawJson: string,
  passphrase: string
): Promise<Omit<PasswordVaultImportSummary, 'snapshot'>> {
  return enqueueWrite(async () => {
    const imported = decryptVaultExport(JSON.parse(rawJson), passphrase)
    const current = await readVaultFromDisk()
    const summary = mergeImportedPasswords(current, imported.entries, 0, 'encrypted-backup')
    if (summary.added > 0 || summary.updated > 0) {
      await writeVaultToDisk(summary.snapshot)
    }
    return {
      added: summary.added,
      updated: summary.updated,
      duplicatesSkipped: summary.duplicatesSkipped,
      skippedInvalid: summary.skippedInvalid,
      format: summary.format
    }
  })
}

export function createStrongPassword(options?: { length?: number; symbols?: boolean }): string {
  return generateStrongPassword(options)
}

function pruneExpiredPrompts(): void {
  const now = Date.now()
  for (const [id, rec] of pendingPrompts) {
    if (rec.expiresAt <= now) {
      pendingPrompts.delete(id)
    }
  }
}

export function clearPendingPromptsForWebContents(webContentsId: number): void {
  for (const [id, rec] of pendingPrompts) {
    if (rec.webContentsId === webContentsId) {
      pendingPrompts.delete(id)
    }
  }
}

/**
 * Evaluates a submitted credential from a verified HTTPS main frame.
 * Returns prompt metadata (without password!) if the user should be offered
 * to save or update the credential, or null if already stored identically.
 */
export async function stageCredentialSavePrompt(input: {
  pageUrl: string
  username: string
  password: string
  webContentsId: number
}): Promise<PendingSavePromptInfo | null> {
  if (!safeStorage.isEncryptionAvailable()) return null
  pruneExpiredPrompts()

  const origin = normalizeVaultOrigin(input.pageUrl)
  if (!origin) return null
  const password = input.password.replace(/\0/g, '').slice(0, 1024)
  if (!password) return null
  const username = input.username.trim().slice(0, 256)

  const snap = await readVaultFromDisk()
  const existing = snap.entries.find(
    (entry) => entry.origin === origin && entry.username.toLowerCase() === username.toLowerCase()
  )
  if (existing && existing.password === password) {
    return null
  }

  // Replace any older pending prompt for the same tab
  clearPendingPromptsForWebContents(input.webContentsId)

  const promptId = randomUUID()
  pendingPrompts.set(promptId, {
    promptId,
    origin,
    username,
    password,
    webContentsId: input.webContentsId,
    expiresAt: Date.now() + PROMPT_TTL_MS
  })

  return {
    promptId,
    origin,
    hostname: new URL(origin).hostname,
    username,
    isUpdate: Boolean(existing)
  }
}

export async function confirmPendingSavePrompt(
  promptId: string,
  overrideUsername?: string
): Promise<{ ok: boolean; entry?: PasswordVaultPublicEntry; status?: 'added' | 'updated' }> {
  pruneExpiredPrompts()
  const record = pendingPrompts.get(promptId)
  if (!record) return { ok: false }
  pendingPrompts.delete(promptId)

  const username =
    typeof overrideUsername === 'string' && overrideUsername.trim().length > 0
      ? overrideUsername.trim()
      : record.username

  const saved = await savePasswordEntry({
    origin: record.origin,
    username,
    password: record.password
  })
  return { ok: true, entry: saved.entry, status: saved.status }
}

export function dismissPendingSavePrompt(promptId: string): void {
  pendingPrompts.delete(promptId)
}

export { PASSWORD_VAULT_VERSION }
