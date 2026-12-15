// Pure policy shared by native extension installation and tests.
export const EXTENSION_LAB_PARTITION = 'persist:nitorel-extension-lab'

export function labWebUrl(raw: string): string | null {
  try {
    const url = new URL(raw)
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null
    return url.href
  } catch {
    return null
  }
}

export function inspectExtensionManifest(raw: unknown): {
  name: string
  version: string
  manifestVersion: 2 | 3
  permissions: string[]
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Geçersiz manifest.')
  const m = raw as Record<string, unknown>
  if (
    (m.manifest_version !== 2 && m.manifest_version !== 3) ||
    typeof m.name !== 'string' ||
    !m.name.trim() ||
    typeof m.version !== 'string' ||
    !m.version.trim()
  ) {
    throw new Error('manifest.json: ad, sürüm ve MV2/MV3 gerekli.')
  }
  const permissions = new Set<string>()
  function collect(value: unknown) {
    if (value === undefined) return
    if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) {
      throw new Error('Geçersiz izin listesi.')
    }
    for (const entry of value) permissions.add(entry)
  }
  for (const key of [
    'permissions',
    'optional_permissions',
    'host_permissions',
    'optional_host_permissions'
  ]) {
    collect(m[key])
  }
  if (Array.isArray(m.content_scripts)) {
    for (const script of m.content_scripts) {
      if (!script || typeof script !== 'object') throw new Error('Geçersiz content script.')
      collect(script.matches)
    }
  }
  if (['nativeMessaging', 'debugger'].some((p) => permissions.has(p))) {
    throw new Error('Native messaging ve debugger izinleri deneysel oturumda desteklenmiyor.')
  }
  return {
    name: m.name,
    version: m.version,
    manifestVersion: m.manifest_version,
    permissions: [...permissions].sort()
  }
}

export function extensionPageUrl(id: string, path: unknown): string | null {
  if (
    !/^[a-p]{32}$/.test(id) ||
    typeof path !== 'string' ||
    !path ||
    path.startsWith('/') ||
    path.includes('\\') ||
    path.includes(':') ||
    path.split('/').some((part) => part === '..' || part === '.') ||
    /[?#%]/.test(path)
  )
    return null
  try {
    const url = new URL(path, `chrome-extension://${id}/`)
    return url.protocol === 'chrome-extension:' && url.hostname === id ? url.href : null
  } catch {
    return null
  }
}
