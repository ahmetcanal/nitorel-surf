/**
 * Pure comparator and platform resolver for Nitorel Surf package updates.
 * - Linux (Arch / Omarchy): tracks `version` (e.g. "0.2.0-33") and `pacman -Syu`.
 * - Windows: tracks `windows.version` (GitHub Releases `.exe` installer + SHA256)
 *   so Linux Arch pkgrel updates never trigger false update banners on Windows.
 */

export interface ParsedPackageVersion {
  major: number
  minor: number
  patch: number
  pkgrel: number
}

export type SurfUpdateChannel = 'pacman' | 'windows-installer' | 'manual'

export interface ResolvedSurfUpdateStatus {
  available: boolean
  current: string
  latest: string
  url: string
  notes: string
  channel: SurfUpdateChannel
  installHint: string
  sha256?: string
}

export const LINUX_UPDATE_FALLBACK_URL = 'https://nitorel.surf/#kurulum'
export const WINDOWS_UPDATE_FALLBACK_URL =
  'https://github.com/chaoticbrainst-stack/nitorel-surf/releases/latest'
export const WINDOWS_GITHUB_RELEASES_API =
  'https://api.github.com/repos/chaoticbrainst-stack/nitorel-surf/releases/latest'

const ALLOWED_LINUX_UPDATE_URL_RE = /^https:\/\/nitorel\.surf(?:\/|#|\?|$)/i
const ALLOWED_WINDOWS_UPDATE_URL_RE =
  /^https:\/\/(?:nitorel\.surf(?:\/|#|\?|$)|github\.com\/chaoticbrainst-stack\/nitorel-surf\/releases(?:\/|$))/i
const ALLOWED_WINDOWS_EXE_DOWNLOAD_RE =
  /^https:\/\/github\.com\/chaoticbrainst-stack\/nitorel-surf\/releases\/download\/[^\s]+\.exe$/i
const SHA256_HEX_RE = /^[a-f0-9]{64}$/i

export function parsePackageVersion(raw: string | null | undefined): ParsedPackageVersion | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim().replace(/^v/i, '')
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-(\d+))?$/.exec(trimmed)
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    pkgrel: match[4] ? Number(match[4]) : 0
  }
}

export function isNewerPackageVersion(
  currentRaw: string | null | undefined,
  latestRaw: string | null | undefined
): boolean {
  const current = parsePackageVersion(currentRaw)
  const latest = parsePackageVersion(latestRaw)
  if (!current || !latest) return false
  if (latest.major !== current.major) return latest.major > current.major
  if (latest.minor !== current.minor) return latest.minor > current.minor
  if (latest.patch !== current.patch) return latest.patch > current.patch
  return latest.pkgrel > current.pkgrel
}

export function defaultPlatformUpdateStatus(
  current: string,
  platform: NodeJS.Platform = process.platform
): ResolvedSurfUpdateStatus {
  if (platform === 'win32') {
    return {
      available: false,
      current,
      latest: current,
      url: WINDOWS_UPDATE_FALLBACK_URL,
      notes: '',
      channel: 'windows-installer',
      installHint: 'GitHub Releases (.exe)'
    }
  }
  if (platform === 'linux') {
    return {
      available: false,
      current,
      latest: current,
      url: LINUX_UPDATE_FALLBACK_URL,
      notes: '',
      channel: 'pacman',
      installHint: 'pacman -Syu'
    }
  }
  return {
    available: false,
    current,
    latest: current,
    url: LINUX_UPDATE_FALLBACK_URL,
    notes: '',
    channel: 'manual',
    installHint: 'nitorel.surf/#kurulum'
  }
}

export function resolvePlatformUpdateStatus(
  current: string,
  data: Record<string, unknown> | null | undefined,
  platform: NodeJS.Platform = process.platform
): ResolvedSurfUpdateStatus {
  const fallback = defaultPlatformUpdateStatus(current, platform)
  if (!data || typeof data !== 'object' || Array.isArray(data)) return fallback

  if (platform === 'win32') {
    const winRaw = data.windows
    if (!winRaw || typeof winRaw !== 'object' || Array.isArray(winRaw)) {
      return fallback
    }
    const win = winRaw as Record<string, unknown>
    const latest = typeof win.version === 'string' ? win.version.trim() : ''
    const url =
      typeof win.url === 'string' && ALLOWED_WINDOWS_UPDATE_URL_RE.test(win.url.trim())
        ? win.url.trim()
        : WINDOWS_UPDATE_FALLBACK_URL
    const notes =
      typeof win.notes === 'string'
        ? win.notes.trim().slice(0, 240)
        : typeof data.notes === 'string'
          ? data.notes.trim().slice(0, 240)
          : ''
    const sha256 =
      typeof win.sha256 === 'string' && SHA256_HEX_RE.test(win.sha256.trim())
        ? win.sha256.trim().toLowerCase()
        : undefined
    return {
      available: isNewerPackageVersion(current, latest),
      current,
      latest: latest || current,
      url,
      notes,
      channel: 'windows-installer',
      installHint: 'GitHub Releases (.exe)',
      ...(sha256 ? { sha256 } : {})
    }
  }

  const latest = typeof data.version === 'string' ? data.version.trim() : ''
  const url =
    typeof data.url === 'string' && ALLOWED_LINUX_UPDATE_URL_RE.test(data.url.trim())
      ? data.url.trim()
      : LINUX_UPDATE_FALLBACK_URL
  const notes = typeof data.notes === 'string' ? data.notes.trim().slice(0, 240) : ''

  return {
    available: isNewerPackageVersion(current, latest),
    current,
    latest: latest || current,
    url,
    notes,
    channel: platform === 'linux' ? 'pacman' : 'manual',
    installHint: platform === 'linux' ? 'pacman -Syu' : 'nitorel.surf/#kurulum'
  }
}

/**
 * Fallback resolver for Windows when `nitorel.surf/version.json` does not yet carry a
 * `windows` section: inspects GitHub's `/releases/latest` payload and only marks an update
 * available when a non-draft, non-prerelease release actually ships a `.exe` installer.
 */
export function resolveWindowsGitHubReleaseStatus(
  current: string,
  release: Record<string, unknown> | null | undefined
): ResolvedSurfUpdateStatus {
  const fallback = defaultPlatformUpdateStatus(current, 'win32')
  if (!release || typeof release !== 'object' || Array.isArray(release)) return fallback
  if (release.draft === true || release.prerelease === true) return fallback

  const assets = Array.isArray(release.assets) ? release.assets : []
  const exeAsset = assets.find((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false
    const record = item as Record<string, unknown>
    return (
      typeof record.browser_download_url === 'string' &&
      ALLOWED_WINDOWS_EXE_DOWNLOAD_RE.test(record.browser_download_url.trim())
    )
  }) as Record<string, unknown> | undefined

  if (!exeAsset) return fallback

  const rawTag = typeof release.tag_name === 'string' ? release.tag_name.trim() : ''
  const latest = rawTag.replace(/^v/i, '')
  if (!parsePackageVersion(latest)) return fallback

  const htmlUrl =
    typeof release.html_url === 'string' &&
    ALLOWED_WINDOWS_UPDATE_URL_RE.test(release.html_url.trim())
      ? release.html_url.trim()
      : WINDOWS_UPDATE_FALLBACK_URL
  const rawNotes = typeof release.name === 'string' ? release.name.trim() : ''

  return {
    available: isNewerPackageVersion(current, latest),
    current,
    latest,
    url: htmlUrl,
    notes: rawNotes.slice(0, 240),
    channel: 'windows-installer',
    installHint: 'GitHub Releases (.exe)'
  }
}
