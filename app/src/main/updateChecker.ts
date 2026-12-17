import { app } from 'electron'
import { getPackageRelease } from './utils'
import {
  defaultPlatformUpdateStatus,
  resolvePlatformUpdateStatus,
  type ResolvedSurfUpdateStatus
} from './updateVersionPolicy'

export type SurfUpdateStatus = ResolvedSurfUpdateStatus

const VERSION_ENDPOINT = 'https://nitorel.surf/version.json'
const CHECK_TIMEOUT_MS = 5000

let cachedStatus: SurfUpdateStatus | null = null

export function getCurrentSurfVersion(): string {
  const pkgrel = process.platform === 'linux' ? getPackageRelease() : ''
  return pkgrel ? `${app.getVersion()}-${pkgrel}` : app.getVersion()
}

export async function checkForSurfUpdate(force = false): Promise<SurfUpdateStatus> {
  const current = getCurrentSurfVersion()
  if (cachedStatus && !force) return cachedStatus

  const fallback = defaultPlatformUpdateStatus(current, process.platform)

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
      const status = resolvePlatformUpdateStatus(current, data, process.platform)
      cachedStatus = status
      return status
    } finally {
      clearTimeout(timer)
    }
  } catch {
    return fallback
  }
}
