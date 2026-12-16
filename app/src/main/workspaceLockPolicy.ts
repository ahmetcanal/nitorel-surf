import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

export type LockRecord = { version: 1; salt: string; hash: string }
export function validWorkspacePassword(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 8 && value.length <= 128
}
export function validLockRecord(value: unknown): value is LockRecord {
  if (!value || typeof value !== 'object') return false
  const r = value as Partial<LockRecord>
  return (
    r.version === 1 &&
    typeof r.salt === 'string' &&
    /^[a-f0-9]{32}$/.test(r.salt) &&
    typeof r.hash === 'string' &&
    /^[a-f0-9]{64}$/.test(r.hash)
  )
}
function derive(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(
      password,
      Buffer.from(salt, 'hex'),
      32,
      { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 },
      (error, key) => (error ? reject(error) : resolve(key))
    )
  )
}
export async function makeWorkspaceLock(password: string): Promise<LockRecord> {
  if (!validWorkspacePassword(password)) throw new Error('Invalid password')
  const salt = randomBytes(16).toString('hex')
  return { version: 1, salt, hash: (await derive(password, salt)).toString('hex') }
}
export async function verifyWorkspaceLock(record: LockRecord, password: unknown): Promise<boolean> {
  if (!validLockRecord(record) || !validWorkspacePassword(password)) return false
  return timingSafeEqual(Buffer.from(record.hash, 'hex'), await derive(password, record.salt))
}
