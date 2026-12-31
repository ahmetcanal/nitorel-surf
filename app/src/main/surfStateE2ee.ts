// End-to-end encryption of the browser state (surf-state). Pure: the transport and the key store are
// passed in. Android's SurfStateCrypto.kt writes the same format; change both together.
import { createCipheriv, createDecipheriv, pbkdf2, randomBytes } from 'node:crypto'
import { pickLang } from '../shared/lang.mjs'

export const SURF_ENCRYPTED_FORMAT = 'nitorel-surf-encrypted'
export const MIN_SYNC_PASSPHRASE = 12
export const MAX_SYNC_PASSPHRASE = 128
export const SURF_KDF_ITERATIONS = 600_000
const MAX_KDF_ITERATIONS = 2_000_000
const MAX_WIRE_BYTES = 2 * 1024 * 1024

export type SurfEnvelope = {
  version: 1
  format: typeof SURF_ENCRYPTED_FORMAT
  kdf: 'PBKDF2-SHA256'
  iterations: number
  salt: string
  iv: string
  data: string
}
export type SurfKey = {
  accountId: string
  key: string
  salt: string
  iterations: number
  /** True once the cloud copy is known to be encrypted: plaintext is then refused. */
  sealed: boolean
}
type Response = { status: number; etag: string | null; body: string }
export type SurfE2eeDeps = {
  request: (
    accountId: string,
    method: 'GET' | 'PUT',
    body?: string,
    etag?: string
  ) => Promise<Response>
  load: () => Promise<SurfKey | null>
  save: (key: SurfKey) => Promise<void>
  clear: () => Promise<void>
}

export function parseSurfEnvelope(body: string): SurfEnvelope | null {
  let x: Record<string, unknown>
  try {
    x = JSON.parse(body)
  } catch {
    return null
  }
  if (x?.format !== SURF_ENCRYPTED_FORMAT) return null
  const n = x.iterations
  if (
    x.version !== 1 ||
    x.kdf !== 'PBKDF2-SHA256' ||
    typeof n !== 'number' ||
    !Number.isInteger(n) ||
    n < SURF_KDF_ITERATIONS ||
    n > MAX_KDF_ITERATIONS ||
    typeof x.salt !== 'string' ||
    typeof x.iv !== 'string' ||
    typeof x.data !== 'string'
  )
    throw Error(
      pickLang(
        'Desteklenmeyen şifreli kayıt. Surf’ü güncelleyin.',
        'Unsupported encrypted record. Please update Surf.'
      )
    )
  return x as SurfEnvelope
}

export const deriveSurfKey = (
  passphrase: string,
  salt: string,
  iterations: number
): Promise<Buffer> =>
  new Promise<Buffer>((resolve, reject) =>
    pbkdf2(
      passphrase.normalize('NFC'),
      Buffer.from(salt, 'base64'),
      iterations,
      32,
      'sha256',
      (error, key) => (error ? reject(error) : resolve(key))
    )
  )

const aad = (accountId: string) => Buffer.from(`nitorel-surf-state|1|${accountId}`)

export function sealSurfState(plain: string, k: SurfKey, iv = randomBytes(12)): string {
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(k.key, 'base64'), iv)
  cipher.setAAD(aad(k.accountId))
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final(), cipher.getAuthTag()])
  const out = JSON.stringify({
    version: 1,
    format: SURF_ENCRYPTED_FORMAT,
    kdf: 'PBKDF2-SHA256',
    iterations: k.iterations,
    salt: k.salt,
    iv: iv.toString('base64'),
    data: data.toString('base64')
  })
  if (Buffer.byteLength(out) > MAX_WIRE_BYTES) {
    throw Error(pickLang('Yedek 2 MB sınırını aşıyor.', 'Backup exceeds the 2 MB limit.'))
  }
  return out
}

export function openSurfState(envelope: SurfEnvelope, k: SurfKey): string {
  try {
    const bytes = Buffer.from(envelope.data, 'base64')
    const decipher = createDecipheriv(
      'aes-256-gcm',
      Buffer.from(k.key, 'base64'),
      Buffer.from(envelope.iv, 'base64'),
      { authTagLength: 16 }
    )
    decipher.setAAD(aad(k.accountId))
    decipher.setAuthTag(bytes.subarray(-16))
    return Buffer.concat([decipher.update(bytes.subarray(0, -16)), decipher.final()]).toString(
      'utf8'
    )
  } catch {
    throw Error(
      pickLang(
        'Şifreli kayıt açılamadı: parola yanlış ya da kayıt bozuk.',
        'Could not unlock encrypted record: wrong passphrase or corrupted data.'
      )
    )
  }
}

export type SurfE2ee = {
  request: SurfE2eeDeps['request']
  status: (accountId: string) => Promise<'new' | 'locked' | 'on'>
  unlock: (accountId: string, passphrase: string) => Promise<void>
  reset: (accountId: string, passphrase: string, localState: string) => Promise<void>
  forget: () => Promise<void>
}

export function createSurfE2ee(deps: SurfE2eeDeps): SurfE2ee {
  const keyFor = async (accountId: string) => {
    const k = await deps.load()
    return k?.accountId === accountId ? k : null
  }
  const newKey = async (
    accountId: string,
    passphrase: string,
    salt = randomBytes(16).toString('base64'),
    iterations = SURF_KDF_ITERATIONS
  ): Promise<SurfKey> => ({
    accountId,
    salt,
    iterations,
    sealed: false,
    key: (await deriveSurfKey(passphrase, salt, iterations)).toString('base64')
  })
  const checkPassphrase = (passphrase: string, creating: boolean) => {
    if (passphrase.length > MAX_SYNC_PASSPHRASE) {
      throw Error(pickLang('Parola çok uzun.', 'Passphrase is too long.'))
    }
    if (creating && passphrase.length < MIN_SYNC_PASSPHRASE) {
      throw Error(
        pickLang(
          `Senkron parolası en az ${MIN_SYNC_PASSPHRASE} karakter olmalı.`,
          `Sync passphrase must be at least ${MIN_SYNC_PASSPHRASE} characters.`
        )
      )
    }
  }
  const read = async (accountId: string) => {
    const res = await deps.request(accountId, 'GET')
    if (res.status !== 200 && res.status !== 404) {
      throw Error(
        pickLang(`Bulut erişimi başarısız (${res.status}).`, `Cloud access failed (${res.status}).`)
      )
    }
    if (res.status === 200 && !res.etag) {
      throw Error(pickLang('Bulut sürümü doğrulanamadı.', 'Could not verify cloud version.'))
    }
    return res
  }
  const upload = async (plain: string, k: SurfKey, etag: string) => {
    const res = await deps.request(k.accountId, 'PUT', sealSurfState(plain, k), etag)
    if (res.status === 412) {
      throw Error(
        pickLang(
          'Başka cihaz bulut kaydını değiştirdi. Tekrar deneyin.',
          'Another device updated the cloud record. Please try again.'
        )
      )
    }
    if (res.status !== 200) {
      throw Error(
        pickLang(
          `Sunucu şifreli kaydı kabul etmedi (${res.status}). Hiçbir şey değişmedi.`,
          `Server rejected the encrypted record (${res.status}). Nothing changed.`
        )
      )
    }
  }

  return {
    /** The same requests as the transport, with plaintext in and out for the caller. */
    async request(
      accountId: string,
      method: 'GET' | 'PUT',
      body?: string,
      etag?: string
    ): Promise<Response> {
      const k = await keyFor(accountId)
      if (method === 'PUT') {
        return deps.request(accountId, method, k ? sealSurfState(body!, k) : body, etag)
      }
      const res = await deps.request(accountId, method)
      if (res.status !== 200) return res
      const envelope = parseSurfEnvelope(res.body)
      if (!envelope) {
        if (k?.sealed) {
          throw Error(
            pickLang(
              'Bulutta beklenmeyen şifresiz bir kopya var; kullanılmadı ve değiştirilmedi.',
              'An unexpected unencrypted copy exists in the cloud; it was neither used nor overwritten.'
            )
          )
        }
        return res
      }
      if (!k || k.salt !== envelope.salt || k.iterations !== envelope.iterations) {
        throw Error(
          pickLang(
            'Bulut kaydı şifreli. “Senkron Şifrelemesi” komutuyla parolanızı girin.',
            'Cloud record is encrypted. Enter your passphrase via the "Sync Encryption" command.'
          )
        )
      }
      const plain = openSurfState(envelope, k)
      if (!k.sealed) await deps.save({ ...k, sealed: true })
      return { ...res, body: plain }
    },
    /** `new`: nothing encrypted yet. `locked`: encrypted, this device has no key. `on`: ready. */
    async status(accountId: string): Promise<'new' | 'locked' | 'on'> {
      const res = await read(accountId)
      const envelope = res.status === 200 ? parseSurfEnvelope(res.body) : null
      const k = await keyFor(accountId)
      if (envelope) return k && k.salt === envelope.salt ? 'on' : 'locked'
      return k && !k.sealed ? 'on' : 'new'
    },
    /** Turns encryption on (rewriting an existing cloud copy) or joins an encrypted one. */
    async unlock(accountId: string, passphrase: string): Promise<void> {
      const res = await read(accountId)
      const envelope = res.status === 200 ? parseSurfEnvelope(res.body) : null
      checkPassphrase(passphrase, !envelope)
      if (envelope) {
        const k = await newKey(accountId, passphrase, envelope.salt, envelope.iterations)
        openSurfState(envelope, k)
        await deps.save({ ...k, sealed: true })
        return
      }
      const k = await newKey(accountId, passphrase)
      if (res.status === 200) await upload(res.body, k, res.etag!)
      await deps.save({ ...k, sealed: res.status === 200 })
    },
    /** Forgotten passphrase: replaces the cloud copy with this device's state under a new one. */
    async reset(accountId: string, passphrase: string, localState: string): Promise<void> {
      checkPassphrase(passphrase, true)
      const res = await read(accountId)
      if (res.status !== 200) {
        throw Error(pickLang('Bulutta sıfırlanacak kayıt yok.', 'No cloud record to reset.'))
      }
      const k = await newKey(accountId, passphrase)
      await upload(localState, k, res.etag!)
      await deps.save({ ...k, sealed: true })
    },
    forget: () => deps.clear()
  }
}
