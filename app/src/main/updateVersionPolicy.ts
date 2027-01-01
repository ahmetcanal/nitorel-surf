/**
 * Pure comparator and platform resolver for Nitorel Surf package updates.
 * - Linux (Arch / Omarchy): tracks `version` (e.g. "0.2.0-33") and `pacman -Syu`.
 * - Windows: tracks `windows.version` (GitHub Releases `.exe` installer + SHA256)
 *   so Linux Arch pkgrel updates never trigger false update banners on Windows.
 * - macOS: tracks `macos.version` (GitHub Releases `.dmg`) the same way; without that section
 *   there is no macOS release yet, so no update is offered.
 */

export interface ParsedPackageVersion {
  major: number
  minor: number
  patch: number
  pkgrel: number
}

export type SurfUpdateChannel = 'pacman' | 'windows-installer' | 'macos-dmg' | 'manual'

export interface ResolvedSurfUpdateStatus {
  available: boolean
  current: string
  latest: string
  url: string
  /** Turkish release notes, or the only text there is. */
  notes: string
  /** English release notes (`notes_en` in version.json). */
  notesEn?: string
  channel: SurfUpdateChannel
  installHint: string
  sha256?: string
}

export const LINUX_UPDATE_FALLBACK_URL = 'https://nitorel.surf/#kurulum'
export const WINDOWS_UPDATE_FALLBACK_URL =
  'https://github.com/ahmetcanal/nitorel-surf/releases/latest'
export const MACOS_UPDATE_FALLBACK_URL = 'https://github.com/ahmetcanal/nitorel-surf/releases'
export const WINDOWS_GITHUB_RELEASES_API =
  'https://api.github.com/repos/ahmetcanal/nitorel-surf/releases/latest'

const ALLOWED_LINUX_UPDATE_URL_RE = /^https:\/\/nitorel\.surf(?:\/|#|\?|$)/i
const ALLOWED_RELEASE_UPDATE_URL_RE =
  /^https:\/\/(?:nitorel\.surf(?:\/|#|\?|$)|github\.com\/ahmetcanal\/nitorel-surf\/releases(?:\/|$))/i
const ALLOWED_WINDOWS_EXE_DOWNLOAD_RE =
  /^https:\/\/github\.com\/ahmetcanal\/nitorel-surf\/releases\/download\/[^\s]+\.exe$/i
const SHA256_HEX_RE = /^[a-f0-9]{64}$/i

const MAX_NOTES_LENGTH = 240

/** Release notes come in both languages; the window picks one, so a language change applies live. */
function readReleaseNotes(source: Record<string, unknown>): { notes: string; notesEn?: string } {
  const read = (value: unknown) =>
    typeof value === 'string' ? value.trim().slice(0, MAX_NOTES_LENGTH) : ''
  const notesEn = read(source.notes_en)
  return { notes: read(source.notes), ...(notesEn ? { notesEn } : {}) }
}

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
  if (platform === 'darwin') {
    return {
      available: false,
      current,
      latest: current,
      url: MACOS_UPDATE_FALLBACK_URL,
      notes: '',
      channel: 'macos-dmg',
      installHint: 'GitHub Releases (.dmg)'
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

  if (platform === 'win32' || platform === 'darwin') {
    const sectionRaw = platform === 'win32' ? data.windows : data.macos
    if (!sectionRaw || typeof sectionRaw !== 'object' || Array.isArray(sectionRaw)) {
      return fallback
    }
    const section = sectionRaw as Record<string, unknown>
    const latest = typeof section.version === 'string' ? section.version.trim() : ''
    const url =
      typeof section.url === 'string' && ALLOWED_RELEASE_UPDATE_URL_RE.test(section.url.trim())
        ? section.url.trim()
        : fallback.url
    const notes = readReleaseNotes(typeof section.notes === 'string' ? section : data)
    const sha256 =
      typeof section.sha256 === 'string' && SHA256_HEX_RE.test(section.sha256.trim())
        ? section.sha256.trim().toLowerCase()
        : undefined
    return {
      available: isNewerPackageVersion(current, latest),
      current,
      latest: latest || current,
      url,
      ...notes,
      channel: fallback.channel,
      installHint: fallback.installHint,
      ...(sha256 ? { sha256 } : {})
    }
  }

  const latest = typeof data.version === 'string' ? data.version.trim() : ''
  const url =
    typeof data.url === 'string' && ALLOWED_LINUX_UPDATE_URL_RE.test(data.url.trim())
      ? data.url.trim()
      : LINUX_UPDATE_FALLBACK_URL

  return {
    available: isNewerPackageVersion(current, latest),
    current,
    latest: latest || current,
    url,
    ...readReleaseNotes(data),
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
    ALLOWED_RELEASE_UPDATE_URL_RE.test(release.html_url.trim())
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

export interface AndroidUpdateStatus {
  available: boolean
  current: string
  latest: string
  versionCode: number
  url: string
  sha256?: string
  notes: string
}

const ALLOWED_ANDROID_UPDATE_URL_RE =
  /^https:\/\/(?:nitorel\.surf\/android(?:[/?#]|$)|github\.com\/ahmetcanal\/nitorel-surf\/releases(?:\/|$))/i

/** Resolves the optional `android` block inside `nitorel.surf/version.json`. */
export function resolveAndroidUpdateStatus(
  currentVersion: string,
  currentCode: number,
  data: Record<string, unknown> | null | undefined
): AndroidUpdateStatus {
  const fallback: AndroidUpdateStatus = {
    available: false,
    current: currentVersion,
    latest: currentVersion,
    versionCode: currentCode,
    url: 'https://nitorel.surf/android',
    notes: ''
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return fallback
  const raw = data.android
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fallback
  const entry = raw as Record<string, unknown>
  const latest = typeof entry.version === 'string' ? entry.version.trim() : ''
  const remoteCode =
    typeof entry.versionCode === 'number' && Number.isInteger(entry.versionCode)
      ? entry.versionCode
      : 0
  const url =
    typeof entry.url === 'string' && ALLOWED_ANDROID_UPDATE_URL_RE.test(entry.url.trim())
      ? entry.url.trim()
      : 'https://nitorel.surf/android'
  const sha256 =
    typeof entry.sha256 === 'string' && SHA256_HEX_RE.test(entry.sha256.trim())
      ? entry.sha256.trim().toLowerCase()
      : undefined
  const notes = typeof entry.notes === 'string' ? entry.notes.trim().slice(0, 240) : ''
  const available =
    (remoteCode > 0 && currentCode > 0 && remoteCode > currentCode) ||
    isNewerPackageVersion(currentVersion, latest)
  return {
    available,
    current: currentVersion,
    latest: latest || currentVersion,
    versionCode: remoteCode || currentCode,
    url,
    notes,
    ...(sha256 ? { sha256 } : {})
  }
}

/** Builds the verified GitHub Releases Windows `.exe` installer URL for a parsed version. */
export function resolveWindowsInstallerDownloadUrl(version: string): string | null {
  const parsed = parsePackageVersion(version)
  if (!parsed) return null
  const tag =
    parsed.pkgrel > 0
      ? `${parsed.major}.${parsed.minor}.${parsed.patch}-${parsed.pkgrel}`
      : `${parsed.major}.${parsed.minor}.${parsed.patch}`
  const url = `https://github.com/ahmetcanal/nitorel-surf/releases/download/${tag}/Nitorel.Surf-${tag}-setup.exe`
  return ALLOWED_WINDOWS_EXE_DOWNLOAD_RE.test(url) ? url : null
}
