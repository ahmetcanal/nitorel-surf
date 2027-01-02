import { app, shell } from 'electron'
import { pickLang } from '@deta/utils/i18n'
import { createHash } from 'node:crypto'
import { createWriteStream, readFileSync } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { getPackageRelease } from './utils'
import {
  defaultPlatformUpdateStatus,
  resolvePlatformUpdateStatus,
  resolveWindowsGitHubReleaseStatus,
  resolveWindowsInstallerDownloadUrl,
  WINDOWS_GITHUB_RELEASES_API,
  type ResolvedSurfUpdateStatus
} from './updateVersionPolicy'

export type SurfUpdateStatus = ResolvedSurfUpdateStatus

const VERSION_ENDPOINT = 'https://nitorel.surf/version.json'
const CHECK_TIMEOUT_MS = 5000
const CACHE_TTL_MS = 5 * 60 * 1000

let cachedStatus: SurfUpdateStatus | null = null
let cachedAt = 0

function readBundledPackageVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(path.join(app.getAppPath(), 'package.json'), 'utf8'))
    if (typeof pkg?.version === 'string' && pkg.version.trim()) return pkg.version.trim()
  } catch {
    // fall back to app.getVersion()
  }
  return ''
}

export function getCurrentSurfVersion(): string {
  const pkgrel = process.platform === 'linux' ? getPackageRelease() : ''
  const rawAppVersion = app.getVersion()
  // On Windows/macOS, extraMetadata.version carries the full `0.2.0-79` release string;
  // fall back to package.json if the OS binary metadata returned a 4-part or stripped version.
  const baseVersion =
    rawAppVersion.includes('-') || pkgrel
      ? rawAppVersion
      : readBundledPackageVersion() || rawAppVersion
  return pkgrel ? `${baseVersion}-${pkgrel}` : baseVersion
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

export type WindowsUpdateDownloadResult = {
  ok: boolean
  filePath?: string
  version?: string
  error?: string
}

const MAX_INSTALLER_BYTES = 350 * 1024 * 1024

/**
 * Downloads the Windows `.exe` installer for the latest version listed in `version.json`,
 * verifies its SHA-256 byte-for-byte before keeping or opening it, and deletes the temp file
 * on any mismatch or network failure.
 */
export async function downloadAndVerifyWindowsUpdate(): Promise<WindowsUpdateDownloadResult> {
  if (process.platform !== 'win32') {
    return {
      ok: false,
      error: pickLang(
        'Bu akış yalnızca Windows kurucusu içindir.',
        'This flow is only available for the Windows installer.'
      )
    }
  }
  const status = await checkForSurfUpdate(true)
  if (!status.available || !status.latest) {
    return {
      ok: false,
      error: pickLang('Yeni Windows sürümü bulunamadı.', 'No new Windows version found.')
    }
  }
  if (!status.sha256) {
    return {
      ok: false,
      error: pickLang(
        'SHA-256 özeti doğrulaması eksik; GitHub Releases sayfasından indirin.',
        'SHA-256 checksum verification is missing; download from the GitHub Releases page.'
      )
    }
  }
  const downloadUrl = resolveWindowsInstallerDownloadUrl(status.latest)
  if (!downloadUrl) {
    return {
      ok: false,
      error: pickLang('Geçersiz sürüm indirme adresi.', 'Invalid release download URL.')
    }
  }

  const downloadsDir = app.getPath('downloads')
  const fileName = `Nitorel.Surf-${status.latest}-setup.exe`
  const finalPath = path.join(downloadsDir, fileName)
  const tmpPath = path.join(downloadsDir, `.${fileName}.${process.pid}.part`)

  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 5 * 60 * 1000)
    const res = await fetch(downloadUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal
    })
    clearTimeout(timer)
    if (!res.ok || !res.body) {
      return {
        ok: false,
        error: pickLang(
          `Kurucu indirilemedi (HTTP ${res.status}).`,
          `Could not download installer (HTTP ${res.status}).`
        )
      }
    }
    const contentLen = Number(res.headers.get('content-length') || 0)
    if (contentLen > MAX_INSTALLER_BYTES) {
      return {
        ok: false,
        error: pickLang(
          'Kurucu dosya boyutu beklenen sınırı aşıyor.',
          'Installer file size exceeds the expected limit.'
        )
      }
    }

    const hash = createHash('sha256')
    let written = 0
    await fs.mkdir(downloadsDir, { recursive: true })
    const out = createWriteStream(tmpPath, { mode: 0o600 })
    const stream = Readable.fromWeb(res.body as unknown as Parameters<typeof Readable.fromWeb>[0])

    await new Promise<void>((resolve, reject) => {
      stream.on('data', (chunk: Buffer) => {
        written += chunk.length
        if (written > MAX_INSTALLER_BYTES) {
          stream.destroy(new Error('installer_too_large'))
          return
        }
        hash.update(chunk)
      })
      stream.on('error', reject)
      out.on('error', reject)
      out.on('finish', () => resolve())
      stream.pipe(out)
    })

    const actualSha = hash.digest('hex').toLowerCase()
    if (actualSha !== status.sha256.toLowerCase()) {
      await fs.unlink(tmpPath).catch(() => {})
      return {
        ok: false,
        error: pickLang(
          'SHA-256 doğrulaması eşleşmedi; indirilen dosya silindi.',
          'SHA-256 verification failed; downloaded file was deleted.'
        )
      }
    }

    await fs.rename(tmpPath, finalPath)
    shell.showItemInFolder(finalPath)
    return { ok: true, filePath: finalPath, version: status.latest }
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => {})
    return {
      ok: false,
      error: pickLang(
        `İndirme tamamlanamadı: ${err instanceof Error ? err.message : String(err)}`,
        `Download failed: ${err instanceof Error ? err.message : String(err)}`
      )
    }
  }
}
