import { app, safeStorage } from 'electron'
import { promises as fs } from 'fs'
import path from 'path'
import { surfStateRequest as rawSurfStateRequest } from './nitorelAccount'
import { createSurfE2ee, type SurfKey } from './surfStateE2ee'

// The derived key, never the passphrase. Protected like the account tokens (nitorel-account.bin).
const keyPath = () => path.join(app.getPath('userData'), 'nitorel-sync-key.bin')

export const surfE2ee = createSurfE2ee({
  request: rawSurfStateRequest,
  async load() {
    let raw: Buffer
    try {
      raw = await fs.readFile(keyPath())
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
    const text = raw[0] === 0x7b /* '{' plain */ ? raw.toString() : safeStorage.decryptString(raw)
    return JSON.parse(text) as SurfKey
  },
  async save(key) {
    const text = JSON.stringify(key)
    const data = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(text) : text
    await fs.writeFile(keyPath(), data, { mode: 0o600 })
  },
  clear: () => fs.rm(keyPath(), { force: true })
})
