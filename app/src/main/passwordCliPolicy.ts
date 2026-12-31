import { pickLang } from '../shared/lang.mjs'

export type ExternalPasswordCliProvider = 'off' | 'bw' | 'op'

function normalizeVaultOrigin(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 4096) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || !parsed.hostname) {
      return null
    }
    return parsed.origin.toLowerCase()
  } catch {
    return null
  }
}

export interface ExternalCliCredential {
  id: string
  origin: string
  username: string
  password: string
  title: string
  source: 'bw' | 'op'
}

export function normalizeCliProvider(raw: unknown): ExternalPasswordCliProvider {
  if (raw === 'bw' || raw === 'op') return raw
  return 'off'
}

function cleanText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return ''
  let out = ''
  for (let i = 0; i < value.length && out.length < maxLen; i++) {
    const code = value.charCodeAt(i)
    if (code >= 32 && code !== 127) out += value[i]
  }
  return out.trim()
}

/**
 * Parses `bw list items --url <origin>` JSON output and strictly filters
 * to exact HTTPS origin matches (zero subdomain bleed).
 */
export function parseBitwardenCliItems(
  rawJson: string,
  expectedOrigin: string
): ExternalCliCredential[] {
  const targetOrigin = normalizeVaultOrigin(expectedOrigin)
  if (!targetOrigin) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(rawJson)
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []

  const results: ExternalCliCredential[] = []
  for (const item of parsed) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const rec = item as Record<string, unknown>
    if (rec.type !== 1) continue // Bitwarden Login type === 1
    const login = rec.login as Record<string, unknown> | undefined
    if (!login || typeof login !== 'object') continue

    const password =
      typeof login.password === 'string' ? login.password.replace(/\0/g, '').slice(0, 1024) : ''
    if (!password) continue

    const uris = Array.isArray(login.uris) ? login.uris : []
    const matched = uris.some((entry) => {
      if (!entry || typeof entry !== 'object') return false
      const uri = (entry as Record<string, unknown>).uri
      return normalizeVaultOrigin(uri) === targetOrigin
    })
    if (!matched) continue

    const id = cleanText(rec.id, 128) || `bw-${results.length}`
    const title = cleanText(rec.name, 120) || new URL(targetOrigin).hostname
    const username = cleanText(login.username, 256)
    results.push({
      id: `bw:${id}`,
      origin: targetOrigin,
      username,
      password,
      title,
      source: 'bw'
    })
    if (results.length >= 20) break
  }
  return results
}

/**
 * Parses `op item list --categories Login --format json` and returns item IDs
 * whose URLs match the exact HTTPS origin.
 */
export function selectOnePasswordMatchingIds(
  rawListJson: string,
  expectedOrigin: string
): string[] {
  const targetOrigin = normalizeVaultOrigin(expectedOrigin)
  if (!targetOrigin) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(rawListJson)
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []

  const ids: string[] = []
  for (const item of parsed) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const rec = item as Record<string, unknown>
    const urls = Array.isArray(rec.urls) ? rec.urls : []
    const matched = urls.some((u) => {
      if (!u || typeof u !== 'object') return false
      return normalizeVaultOrigin((u as Record<string, unknown>).href) === targetOrigin
    })
    if (!matched) continue
    const id = cleanText(rec.id, 128)
    if (id && /^[a-zA-Z0-9_-]+$/.test(id)) {
      ids.push(id)
      if (ids.length >= 10) break
    }
  }
  return ids
}

/**
 * Parses `op item get <id> --format json` for a single matched login item.
 */
export function parseOnePasswordItemDetail(
  rawItemJson: string,
  expectedOrigin: string
): ExternalCliCredential | null {
  const targetOrigin = normalizeVaultOrigin(expectedOrigin)
  if (!targetOrigin) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(rawItemJson)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const rec = parsed as Record<string, unknown>

  const urls = Array.isArray(rec.urls) ? rec.urls : []
  const matched = urls.some((u) => {
    if (!u || typeof u !== 'object') return false
    return normalizeVaultOrigin((u as Record<string, unknown>).href) === targetOrigin
  })
  if (!matched) return null

  const fields = Array.isArray(rec.fields) ? rec.fields : []
  let username = ''
  let password = ''
  for (const f of fields) {
    if (!f || typeof f !== 'object') continue
    const field = f as Record<string, unknown>
    const purpose = typeof field.purpose === 'string' ? field.purpose.toUpperCase() : ''
    const label = typeof field.label === 'string' ? field.label.toLowerCase() : ''
    const val = typeof field.value === 'string' ? field.value : ''
    if (!val) continue
    if (purpose === 'USERNAME' || (!username && (label === 'username' || label === 'email'))) {
      username = cleanText(val, 256)
    } else if (purpose === 'PASSWORD' || (!password && label === 'password')) {
      password = val.replace(/\0/g, '').slice(0, 1024)
    }
  }
  if (!password) return null

  const id = cleanText(rec.id, 128) || 'op-item'
  const title = cleanText(rec.title, 120) || new URL(targetOrigin).hostname
  return {
    id: `op:${id}`,
    origin: targetOrigin,
    username,
    password,
    title,
    source: 'op'
  }
}

/** What the selected password CLI can do right now. */
export type ExternalCliState =
  | 'off'
  | 'missing'
  | 'unlocked'
  | 'locked'
  | 'signed-out'
  | 'unknown'
  /** Usable as far as can be told without an unlock prompt; the lookup reports the rest. */
  | 'unchecked'

/** Parses `bw status` (JSON: `{"status":"unlocked" | "locked" | "unauthenticated", ...}`). */
export function parseBitwardenStatus(rawStatusJson: string): ExternalCliState {
  try {
    const parsed = JSON.parse(rawStatusJson) as Record<string, unknown> | null
    const status = parsed && typeof parsed === 'object' ? parsed.status : undefined
    if (status === 'unlocked') return 'unlocked'
    if (status === 'locked') return 'locked'
    if (status === 'unauthenticated') return 'signed-out'
  } catch {
    // fall through
  }
  return 'unknown'
}

/** `op account list --format json`: no account means the CLI is not set up. */
export function parseOnePasswordAccounts(rawAccountsJson: string): ExternalCliState {
  try {
    const parsed = JSON.parse(rawAccountsJson)
    if (Array.isArray(parsed)) return parsed.length ? 'unchecked' : 'signed-out'
  } catch {
    // fall through
  }
  return 'unchecked'
}

/** Classifies a failed `op` call from its error output. */
export function classifyOnePasswordError(stderr: unknown): ExternalCliState {
  const text = typeof stderr === 'string' ? stderr.toLowerCase() : ''
  if (/not currently signed in|no accounts configured|sign in|signin|session expired/.test(text)) {
    return 'signed-out'
  }
  if (/locked|authorization prompt dismissed|biometric/.test(text)) return 'locked'
  return 'unknown'
}

/**
 * A short Turkish note for the user when the CLI cannot give logins. `null` when there is
 * nothing to say (bridge off, or the vault is open).
 */
export function externalCliStateMessage(
  provider: ExternalPasswordCliProvider,
  state: ExternalCliState
): string | null {
  if (provider === 'off' || state === 'off' || state === 'unlocked' || state === 'unchecked') {
    return null
  }
  const name = provider === 'bw' ? 'Bitwarden CLI' : '1Password CLI'
  switch (state) {
    case 'missing':
      return pickLang(`${name} (${provider}) bulunamadı.`, `${name} (${provider}) was not found.`)
    case 'locked':
      return provider === 'bw'
        ? pickLang(
            `${name} kilitli: terminalde "bw unlock" çalıştırıp BW_SESSION değişkenini ayarla, sonra Surf'ü yeniden aç.`,
            `${name} is locked: run "bw unlock" in a terminal, set BW_SESSION, and restart Surf.`
          )
        : pickLang(
            `${name} kilitli: 1Password uygulamasının kilidini aç.`,
            `${name} is locked: unlock the 1Password app.`
          )
    case 'signed-out':
      return provider === 'bw'
        ? pickLang(
            `${name} oturumu yok: terminalde "bw login" çalıştır.`,
            `${name} is signed out: run "bw login" in a terminal.`
          )
        : pickLang(
            `${name} oturumu yok: terminalde "op signin" çalıştır veya 1Password uygulamasında CLI entegrasyonunu aç.`,
            `${name} is signed out: run "op signin" in a terminal or enable CLI integration in the 1Password app.`
          )
    default:
      return pickLang(
        `${name} yanıt vermedi; kayıtlar okunamadı.`,
        `${name} did not respond; could not read entries.`
      )
  }
}
