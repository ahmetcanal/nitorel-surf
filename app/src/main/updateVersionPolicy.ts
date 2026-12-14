/**
 * Pure comparator for Arch / Nitorel Surf package versions like "0.2.0-20" vs "0.2.0-21".
 * Pure module (no Electron imports) so it can be unit-tested with Node.
 */

export interface ParsedPackageVersion {
  major: number
  minor: number
  patch: number
  pkgrel: number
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
