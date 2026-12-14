import { app } from 'electron'
import { getPackageRelease } from './utils'
import { isNewerPackageVersion } from './updateVersionPolicy'

export interface SurfUpdateStatus {
  available: boolean
  current: string
  latest: string
  url: string
  notes: string
}

const VERSION_ENDPOINT = 'https://nitorel.surf/version.json'
const CHECK_TIMEOUT_MS = 5000

let cachedStatus: SurfUpdateStatus | null = null

export function getCurrentSurfVersion(): string {
  const pkgrel = getPackageRelease()
  return pkgrel ? `${app.getVersion()}-${pkgrel}` : app.getVersion()
}

export async function checkForSurfUpdate(force = false): Promise<SurfUpdateStatus> {
  const current = getCurrentSurfVersion()
  if (cachedStatus && !force) return cachedStatus

  const fallback: SurfUpdateStatus = {
    available: false,
    current,
    latest: current,
    url: 'https://nitorel.surf/#kurulum',
    notes: ''
  }

  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS)
    try {
      const res = await fetch(VERSION_ENDPOINT, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal
      })
      if (!res.ok) return fallback
      const data = (await res.json()) as Record<string, unknown>
      const latest = typeof data.version === 'string' ? data.version.trim() : ''
      const url =
        typeof data.url === 'string' && /^https:\/\/nitorel\.surf\b/i.test(data.url)
          ? data.url
          : 'https://nitorel.surf/#kurulum'
      const notes = typeof data.notes === 'string' ? data.notes.trim().slice(0, 240) : ''

      const status: SurfUpdateStatus = {
        available: isNewerPackageVersion(current, latest),
        current,
        latest: latest || current,
        url,
        notes
      }
      cachedStatus = status
      return status
    } finally {
      clearTimeout(timer)
    }
  } catch {
    return fallback
  }
}
