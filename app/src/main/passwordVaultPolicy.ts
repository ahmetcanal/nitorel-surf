import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomInt,
  randomUUID,
  scryptSync
} from 'node:crypto'
import { pickLang } from '../shared/lang.mjs'

export const PASSWORD_VAULT_VERSION = 1
export const PASSWORD_VAULT_MAX_ENTRIES = 2000
export const PASSWORD_CSV_MAX_BYTES = 10 * 1024 * 1024
export const PASSWORD_EXPORT_FORMAT = 'nitorel-surf-passwords-encrypted'
export const PASSWORD_EXPORT_MIN_PASSPHRASE = 8

const SCRYPT_N = 32768
const SCRYPT_R = 8
const SCRYPT_P = 1
const SCRYPT_KEY_LEN = 32
const SCRYPT_MAXMEM = 64 * 1024 * 1024

export interface PasswordVaultEntry {
  id: string
  origin: string
  username: string
  password: string
  title: string
  note: string
  createdAt: string
  updatedAt: string
  lastUsedAt?: string
}

export type PasswordVaultPublicEntry = Omit<PasswordVaultEntry, 'password'> & {
  source?: 'local' | 'bw' | 'op'
}

export interface PasswordVaultSnapshot {
  version: 1
  entries: PasswordVaultEntry[]
}

export interface ParsedPasswordRow {
  origin: string
  username: string
  password: string
  title: string
  note: string
}

export interface PasswordCsvParseResult {
  format: 'chrome' | 'firefox' | 'bitwarden' | 'generic'
  rows: ParsedPasswordRow[]
  skippedInvalid: number
}

export interface PasswordVaultImportSummary {
  snapshot: PasswordVaultSnapshot
  added: number
  updated: number
  duplicatesSkipped: number
  skippedInvalid: number
  format?: string
}

export interface EncryptedPasswordExportEnvelope {
  format: typeof PASSWORD_EXPORT_FORMAT
  version: 1
  kdf: 'scrypt'
  kdfParams: { N: number; r: number; p: number }
  cipher: 'aes-256-gcm'
  salt: string
  iv: string
  tag: string
  ciphertext: string
  exportedAt: string
}

function stripControlChars(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return ''
  let out = ''
  for (let i = 0; i < value.length && out.length < maxLen; i++) {
    const code = value.charCodeAt(i)
    if (code >= 32 && code !== 127) {
      out += value[i]
    }
  }
  return out.trim()
}

function sanitizePassword(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.replace(/\0/g, '').slice(0, 1024)
}

/**
 * Normalizes a URL to an exact HTTPS origin (`https://host[:port]`).
 * Rejects plain HTTP, credentials-in-URL, non-web schemes, and malformed URLs.
 * Exact origin equality prevents subdomain credential leakage.
 */
export function normalizeVaultOrigin(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 4096) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:') return null
    if (parsed.username || parsed.password) return null
    if (!parsed.hostname) return null
    return parsed.origin.toLowerCase()
  } catch {
    return null
  }
}

export function isExactOriginMatch(entryOrigin: string, pageUrl: string): boolean {
  const normalizedEntry = normalizeVaultOrigin(entryOrigin)
  const normalizedPage = normalizeVaultOrigin(pageUrl)
  return normalizedEntry !== null && normalizedPage !== null && normalizedEntry === normalizedPage
}

export function defaultPasswordVaultSnapshot(): PasswordVaultSnapshot {
  return { version: PASSWORD_VAULT_VERSION, entries: [] }
}

export function toPublicEntry(
  entry: PasswordVaultEntry,
  source: 'local' | 'bw' | 'op' = 'local'
): PasswordVaultPublicEntry {
  return {
    id: entry.id,
    origin: entry.origin,
    username: entry.username,
    title: entry.title,
    note: entry.note,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    ...(entry.lastUsedAt ? { lastUsedAt: entry.lastUsedAt } : {}),
    source
  }
}

export function sanitizePasswordVaultSnapshot(raw: unknown): PasswordVaultSnapshot {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Invalid password vault payload')
  }
  const obj = raw as Record<string, unknown>
  if (obj.version !== PASSWORD_VAULT_VERSION || !Array.isArray(obj.entries)) {
    throw new Error('Unsupported password vault version')
  }

  const seenIds = new Set<string>()
  const entries: PasswordVaultEntry[] = []
  const nowIso = new Date().toISOString()

  for (const item of obj.entries) {
    if (entries.length >= PASSWORD_VAULT_MAX_ENTRIES) break
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const rec = item as Record<string, unknown>
    const origin = normalizeVaultOrigin(rec.origin)
    const password = sanitizePassword(rec.password)
    if (!origin || !password) continue

    const rawId = stripControlChars(rec.id, 128)
    const id = rawId && !seenIds.has(rawId) ? rawId : randomUUID()
    seenIds.add(id)

    const username = stripControlChars(rec.username, 256)
    const hostname = new URL(origin).hostname
    const title = stripControlChars(rec.title, 120) || hostname
    const note = stripControlChars(rec.note, 500)
    const createdAt = stripControlChars(rec.createdAt, 64) || nowIso
    const updatedAt = stripControlChars(rec.updatedAt, 64) || createdAt
    const lastUsedAt = stripControlChars(rec.lastUsedAt, 64) || undefined

    entries.push({
      id,
      origin,
      username,
      password,
      title,
      note,
      createdAt,
      updatedAt,
      ...(lastUsedAt ? { lastUsedAt } : {})
    })
  }

  return { version: PASSWORD_VAULT_VERSION, entries }
}

export function upsertPasswordEntry(
  snapshot: PasswordVaultSnapshot,
  input: {
    id?: string
    origin: string
    username: string
    password: string
    title?: string
    note?: string
  },
  nowIso: string = new Date().toISOString()
): { snapshot: PasswordVaultSnapshot; entry: PasswordVaultEntry; status: 'added' | 'updated' } {
  const origin = normalizeVaultOrigin(input.origin)
  if (!origin) {
    throw new Error(
      pickLang(
        'Şifre kasası yalnızca geçerli HTTPS adreslerini (https://...) kabul eder.',
        'Password vault only accepts valid HTTPS addresses (https://...).'
      )
    )
  }
  const password = sanitizePassword(input.password)
  if (!password) {
    throw new Error(pickLang('Şifre boş olamaz.', 'Password cannot be empty.'))
  }
  const username = stripControlChars(input.username, 256)
  const hostname = new URL(origin).hostname
  const title = stripControlChars(input.title, 120) || hostname
  const note = stripControlChars(input.note, 500)

  const existingIndex = snapshot.entries.findIndex((entry) => {
    if (input.id && entry.id === input.id) return true
    return entry.origin === origin && entry.username.toLowerCase() === username.toLowerCase()
  })

  if (existingIndex >= 0) {
    const prev = snapshot.entries[existingIndex]
    const updated: PasswordVaultEntry = {
      ...prev,
      origin,
      username,
      password,
      title,
      note,
      updatedAt: nowIso
    }
    const nextEntries = [...snapshot.entries]
    nextEntries[existingIndex] = updated
    return {
      snapshot: { version: PASSWORD_VAULT_VERSION, entries: nextEntries },
      entry: updated,
      status: 'updated'
    }
  }

  if (snapshot.entries.length >= PASSWORD_VAULT_MAX_ENTRIES) {
    throw new Error(
      pickLang(
        `Şifre kasası üst sınırına (${PASSWORD_VAULT_MAX_ENTRIES}) ulaştı.`,
        `Password vault reached its maximum capacity (${PASSWORD_VAULT_MAX_ENTRIES}).`
      )
    )
  }

  const created: PasswordVaultEntry = {
    id: randomUUID(),
    origin,
    username,
    password,
    title,
    note,
    createdAt: nowIso,
    updatedAt: nowIso
  }

  return {
    snapshot: {
      version: PASSWORD_VAULT_VERSION,
      entries: [created, ...snapshot.entries]
    },
    entry: created,
    status: 'added'
  }
}

export function deletePasswordEntry(
  snapshot: PasswordVaultSnapshot,
  id: string
): { snapshot: PasswordVaultSnapshot; removed: boolean } {
  const nextEntries = snapshot.entries.filter((e) => e.id !== id)
  return {
    snapshot: { version: PASSWORD_VAULT_VERSION, entries: nextEntries },
    removed: nextEntries.length !== snapshot.entries.length
  }
}

export function markPasswordUsed(
  snapshot: PasswordVaultSnapshot,
  id: string,
  nowIso: string = new Date().toISOString()
): PasswordVaultSnapshot {
  let changed = false
  const entries = snapshot.entries.map((entry) => {
    if (entry.id !== id) return entry
    changed = true
    return { ...entry, lastUsedAt: nowIso }
  })
  return changed ? { version: PASSWORD_VAULT_VERSION, entries } : snapshot
}

export function findEntriesForOrigin(
  snapshot: PasswordVaultSnapshot,
  pageUrl: string
): PasswordVaultEntry[] {
  const origin = normalizeVaultOrigin(pageUrl)
  if (!origin) return []
  return snapshot.entries
    .filter((entry) => entry.origin === origin)
    .sort((a, b) => (b.lastUsedAt ?? b.updatedAt).localeCompare(a.lastUsedAt ?? a.updatedAt))
}

export function generateStrongPassword(options?: { length?: number; symbols?: boolean }): string {
  const rawLen =
    typeof options?.length === 'number' && Number.isFinite(options.length)
      ? Math.floor(options.length)
      : 20
  const length = Math.max(12, Math.min(64, rawLen))
  const useSymbols = options?.symbols !== false

  const lower = 'abcdefghijkmnopqrstuvwxyz'
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
  const digits = '23456789'
  const symbols = '!@#$%^&*-_=+?'
  const sets = useSymbols ? [lower, upper, digits, symbols] : [lower, upper, digits]
  const all = sets.join('')

  const chars: string[] = sets.map((set) => set[randomInt(0, set.length)])
  while (chars.length < length) {
    chars.push(all[randomInt(0, all.length)])
  }

  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(0, i + 1)
    const tmp = chars[i]
    chars[i] = chars[j]
    chars[j] = tmp
  }
  return chars.join('')
}

/**
 * RFC 4180 linear-time CSV parser supporting quoted fields, escaped quotes,
 * embedded newlines, and UTF-8 BOM.
 */
export function parseCsvRecords(input: string, maxRows = 5000): string[][] {
  if (typeof input !== 'string' || input.length === 0) return []
  const source = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < source.length; i++) {
    const ch = source[i]
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < source.length && source[i + 1] === '"') {
          field += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
      continue
    }

    if (ch === '"' && field.length === 0) {
      inQuotes = true
    } else if (ch === ',') {
      row.push(field)
      field = ''
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && i + 1 < source.length && source[i + 1] === '\n') {
        i += 1
      }
      row.push(field)
      field = ''
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row)
        if (rows.length >= maxRows) break
      }
      row = []
    } else {
      field += ch
    }
  }

  if (rows.length < maxRows && (field.length > 0 || row.length > 0)) {
    row.push(field)
    if (row.some((cell) => cell.length > 0)) {
      rows.push(row)
    }
  }

  return rows
}

export function parsePasswordsCsv(csvText: string): PasswordCsvParseResult {
  const clipped =
    csvText.length > PASSWORD_CSV_MAX_BYTES ? csvText.slice(0, PASSWORD_CSV_MAX_BYTES) : csvText
  const records = parseCsvRecords(clipped, PASSWORD_VAULT_MAX_ENTRIES + 500)
  if (records.length < 2) {
    return { format: 'generic', rows: [], skippedInvalid: 0 }
  }

  const headers = records[0].map((h) => h.trim().toLowerCase())
  const col = (...names: string[]): number => {
    for (const name of names) {
      const idx = headers.indexOf(name)
      if (idx !== -1) return idx
    }
    return -1
  }

  const isBitwarden = headers.includes('login_uri') && headers.includes('login_password')
  const isFirefox = headers.includes('httprealm') || headers.includes('formactionorigin')
  const isChrome =
    headers.includes('name') && headers.includes('url') && headers.includes('password')
  const format: PasswordCsvParseResult['format'] = isBitwarden
    ? 'bitwarden'
    : isFirefox
      ? 'firefox'
      : isChrome
        ? 'chrome'
        : 'generic'

  const urlIdx = col('login_uri', 'url', 'origin', 'website', 'formactionorigin')
  const userIdx = col('login_username', 'username', 'user', 'email', 'login')
  const passIdx = col('login_password', 'password', 'pass')
  const titleIdx = col('name', 'title')
  const noteIdx = col('notes', 'note', 'comments')
  const typeIdx = col('type')

  if (urlIdx === -1 || passIdx === -1) {
    throw new Error(
      pickLang(
        'Desteklenen şifre CSV başlıkları bulunamadı (Chrome, Brave, Firefox veya Bitwarden CSV).',
        'No supported password CSV headers found (Chrome, Brave, Firefox, or Bitwarden CSV).'
      )
    )
  }

  const rows: ParsedPasswordRow[] = []
  let skippedInvalid = 0

  for (let i = 1; i < records.length; i++) {
    const rec = records[i]
    if (typeIdx !== -1) {
      const rowType = (rec[typeIdx] ?? '').trim().toLowerCase()
      if (rowType && rowType !== 'login') {
        skippedInvalid += 1
        continue
      }
    }

    const rawUrl = (rec[urlIdx] ?? '').trim()
    // Bitwarden may contain comma/newline separated URIs in login_uri; take first valid HTTPS origin
    const candidateUrls = rawUrl
      .split(/[\r\n]+/)
      .map((s) => s.trim())
      .filter(Boolean)
    let origin: string | null = null
    for (const candidate of candidateUrls) {
      origin = normalizeVaultOrigin(candidate)
      if (origin) break
    }
    const password = sanitizePassword(rec[passIdx] ?? '')
    if (!origin || !password) {
      skippedInvalid += 1
      continue
    }

    const username = userIdx !== -1 ? stripControlChars(rec[userIdx] ?? '', 256) : ''
    const hostname = new URL(origin).hostname
    const title = (titleIdx !== -1 ? stripControlChars(rec[titleIdx] ?? '', 120) : '') || hostname
    const note = noteIdx !== -1 ? stripControlChars(rec[noteIdx] ?? '', 500) : ''

    rows.push({ origin, username, password, title, note })
  }

  return { format, rows, skippedInvalid }
}

export function mergeImportedPasswords(
  initial: PasswordVaultSnapshot,
  rows: readonly ParsedPasswordRow[],
  skippedInvalid = 0,
  format?: string,
  nowIso: string = new Date().toISOString()
): PasswordVaultImportSummary {
  let snapshot = initial
  let added = 0
  let updated = 0
  let duplicatesSkipped = 0
  let invalid = skippedInvalid

  for (const row of rows) {
    const existing = snapshot.entries.find(
      (entry) =>
        entry.origin === row.origin && entry.username.toLowerCase() === row.username.toLowerCase()
    )
    if (existing && existing.password === row.password) {
      duplicatesSkipped += 1
      continue
    }
    try {
      const res = upsertPasswordEntry(snapshot, row, nowIso)
      snapshot = res.snapshot
      if (res.status === 'added') added += 1
      else updated += 1
    } catch {
      invalid += 1
    }
  }

  return {
    snapshot,
    added,
    updated,
    duplicatesSkipped,
    skippedInvalid: invalid,
    ...(format ? { format } : {})
  }
}

export function encryptVaultExport(
  snapshot: PasswordVaultSnapshot,
  passphrase: string,
  nowIso: string = new Date().toISOString()
): EncryptedPasswordExportEnvelope {
  if (typeof passphrase !== 'string' || passphrase.length < PASSWORD_EXPORT_MIN_PASSPHRASE) {
    throw new Error(
      pickLang(
        `Dışa aktarma parolası en az ${PASSWORD_EXPORT_MIN_PASSPHRASE} karakter olmalı.`,
        `Export passphrase must be at least ${PASSWORD_EXPORT_MIN_PASSPHRASE} characters.`
      )
    )
  }
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const key = scryptSync(passphrase, salt, SCRYPT_KEY_LEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAXMEM
  })
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const plaintext = Buffer.from(JSON.stringify(snapshot), 'utf8')
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()])
  const tag = cipher.getAuthTag()

  return {
    format: PASSWORD_EXPORT_FORMAT,
    version: 1,
    kdf: 'scrypt',
    kdfParams: { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P },
    cipher: 'aes-256-gcm',
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: ciphertext.toString('base64'),
    exportedAt: nowIso
  }
}

export function decryptVaultExport(raw: unknown, passphrase: string): PasswordVaultSnapshot {
  if (typeof passphrase !== 'string' || passphrase.length === 0) {
    throw new Error(pickLang('Şifre çözme parolası gerekli.', 'Decryption passphrase is required.'))
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(pickLang('Geçersiz şifreli yedek dosyası.', 'Invalid encrypted backup file.'))
  }
  const env = raw as Record<string, unknown>
  if (
    env.format !== PASSWORD_EXPORT_FORMAT ||
    env.version !== 1 ||
    env.kdf !== 'scrypt' ||
    env.cipher !== 'aes-256-gcm' ||
    typeof env.salt !== 'string' ||
    typeof env.iv !== 'string' ||
    typeof env.tag !== 'string' ||
    typeof env.ciphertext !== 'string'
  ) {
    throw new Error(
      pickLang('Desteklenmeyen şifreli yedek biçimi.', 'Unsupported encrypted backup format.')
    )
  }

  const params = env.kdfParams as Record<string, unknown> | undefined
  const N = typeof params?.N === 'number' ? params.N : SCRYPT_N
  const r = typeof params?.r === 'number' ? params.r : SCRYPT_R
  const p = typeof params?.p === 'number' ? params.p : SCRYPT_P
  if (N < 16384 || N > 131072 || (N & (N - 1)) !== 0 || r < 1 || r > 16 || p < 1 || p > 4) {
    throw new Error(
      pickLang('Geçersiz anahtar türetme parametreleri.', 'Invalid key derivation parameters.')
    )
  }

  const salt = Buffer.from(env.salt, 'base64')
  const iv = Buffer.from(env.iv, 'base64')
  const tag = Buffer.from(env.tag, 'base64')
  const ciphertext = Buffer.from(env.ciphertext, 'base64')
  if (salt.length !== 16 || iv.length !== 12 || tag.length !== 16) {
    throw new Error(pickLang('Bozuk şifreli yedek başlığı.', 'Corrupted encrypted backup header.'))
  }

  const key = scryptSync(passphrase, salt, SCRYPT_KEY_LEN, {
    N,
    r,
    p,
    maxmem: SCRYPT_MAXMEM
  })
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv)
    decipher.setAuthTag(tag)
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
    return sanitizePasswordVaultSnapshot(JSON.parse(plain))
  } catch {
    throw new Error(
      pickLang(
        'Parola yanlış veya şifreli yedek dosyası bozulmuş.',
        'Incorrect passphrase or corrupted encrypted backup file.'
      )
    )
  }
}
