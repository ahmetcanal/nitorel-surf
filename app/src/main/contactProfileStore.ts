import { app, safeStorage } from 'electron'
import fs from 'node:fs/promises'
import path from 'node:path'
import {
  emptyContactProfile,
  sanitizeContactProfile,
  type ContactProfile
} from './contactProfilePolicy'

const PROFILE_FILENAME = 'nitorel-contact-profile.vault'
const MAGIC_HEADER = Buffer.from('NCP1', 'ascii')

let cachedProfile: ContactProfile | null = null
let writeQueue: Promise<unknown> = Promise.resolve()

function getProfilePath(): string {
  return path.join(app.getPath('userData'), PROFILE_FILENAME)
}

export async function getContactProfile(): Promise<ContactProfile> {
  if (cachedProfile) return cachedProfile
  let raw: Buffer
  try {
    raw = await fs.readFile(getProfilePath())
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    cachedProfile = emptyContactProfile()
    return cachedProfile
  }

  try {
    let text: string
    if (
      raw.length > MAGIC_HEADER.length &&
      raw.subarray(0, MAGIC_HEADER.length).equals(MAGIC_HEADER)
    ) {
      text = safeStorage.decryptString(raw.subarray(MAGIC_HEADER.length))
    } else {
      text = raw.toString('utf8')
    }
    cachedProfile = sanitizeContactProfile(JSON.parse(text))
  } catch {
    cachedProfile = emptyContactProfile()
  }
  return cachedProfile
}

export function saveContactProfile(input: unknown): Promise<ContactProfile> {
  const task = writeQueue.then(async () => {
    const clean = sanitizeContactProfile(input)
    const filePath = getProfilePath()
    await fs.mkdir(path.dirname(filePath), { recursive: true })
    const json = JSON.stringify(clean)
    const payload = safeStorage.isEncryptionAvailable()
      ? Buffer.concat([MAGIC_HEADER, safeStorage.encryptString(json)])
      : Buffer.from(json, 'utf8')
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`
    await fs.writeFile(tmpPath, payload, { mode: 0o600 })
    await fs.rename(tmpPath, filePath)
    cachedProfile = clean
    return clean
  })
  writeQueue = task.catch(() => {})
  return task
}

export function clearContactProfile(): Promise<ContactProfile> {
  return saveContactProfile(emptyContactProfile())
}
