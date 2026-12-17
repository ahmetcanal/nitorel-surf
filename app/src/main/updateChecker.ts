import { app } from 'electron'
import { getPackageRelease } from './utils'
import {
  defaultPlatformUpdateStatus,
  resolvePlatformUpdateStatus,
  resolveWindowsGitHubReleaseStatus,
  WINDOWS_GITHUB_RELEASES_API,
  type ResolvedSurfUpdateStatus
} from './updateVersionPolicy'

export type SurfUpdateStatus = ResolvedSurfUpdateStatus

const VERSION_ENDPOINT = 'https://nitorel.surf/version.json'
const CHECK_TIMEOUT_MS = 5000
const CACHE_TTL_MS = 30 * 60 * 1000

let cachedStatus: SurfUpdateStatus | null = null
let cachedAt = 0

export function getCurrentSurfVersion(): string {
  const pkgrel = process.platform === 'linux' ? getPackageRelease() : ''
  return pkgrel ? `${app.getVersion()}-${pkgrel}` : app.getVersion()
}

async function fetchJsonWithTimeout(
  url: string,
  extraHeaders?: Record<string, string>
): Promise<Record<string, unknown> | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS)
  try {
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        ...(extraHeaders ?? {})
      },
      signal: controller.signal
    })
    if (!res.ok) return null
    const json = (await res.json()) as unknown
    return json && typeof json === 'object' && !Array.isArray(json)
      ? (json as Record<string, unknown>)
      : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export async function checkForSurfUpdate(force = false): Promise<SurfUpdateStatus> {
  const current = getCurrentSurfVersion()
  const now = Date.now()
  if (cachedStatus && !force && now - cachedAt < CACHE_TTL_MS) {
    return cachedStatus
  }

  const fallback = defaultPlatformUpdateStatus(current, process.platform)
  const data = await fetchJsonWithTimeout(VERSION_ENDPOINT)

  if (data) {
    const hasWindowsSection =
      data.windows && typeof data.windows === 'object' && !Array.isArray(data.windows)
    if (process.platform !== 'win32' || hasWindowsSection) {
      const status = resolvePlatformUpdateStatus(current, data, process.platform)
      cachedStatus = status
      cachedAt = now
      return status
    }
  }

  if (process.platform === 'win32') {
    const release = await fetchJsonWithTimeout(WINDOWS_GITHUB_RELEASES_API, {
      'User-Agent': `Nitorel-Surf/${current}`
    })
    if (release) {
      const status = resolveWindowsGitHubReleaseStatus(current, release)
      cachedStatus = status
      cachedAt = now
      return status
    }
  }

  return fallback
}
