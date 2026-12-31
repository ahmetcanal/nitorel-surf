import { pickLang } from '../shared/lang.mjs'

export const WORKSPACE_EXTENSIONS_FILE = 'nitorel-workspace-extensions.json'
export const MAX_EXTENSIONS_PER_WORKSPACE = 20

const WORKSPACE_ID_RE = /^ws-[a-z0-9-]{1,64}$/
const EXTENSION_ID_RE = /^[a-p]{32}$/

export interface PersistedWorkspaceExtension {
  id: string
  path: string
  name: string
  version: string
  manifestVersion: 2 | 3
  permissions: string[]
  installedAt: string
}

export interface WorkspaceExtensionsRegistry {
  version: 1
  byWorkspace: Record<string, PersistedWorkspaceExtension[]>
}

export interface WorkspaceExtensionSummary extends PersistedWorkspaceExtension {
  loaded: boolean
  popupPath: string | null
  optionsPath: string | null
}

/**
 * Electron does not expose a native CRX3 protobuf signature verifier against trusted
 * publisher keys. Unpacking a .crx archive without cryptographic verification would
 * weaken security, so .crx installation is intentionally blocked until a verified
 * CRX3 validation path exists.
 */
export function assertSupportedExtensionSourcePath(rawPath: unknown): string {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    throw new Error(
      pickLang('Geçerli bir eklenti klasörü seçin.', 'Select a valid extension folder.')
    )
  }
  const trimmed = rawPath.trim()
  if (/\.crx$/i.test(trimmed)) {
    throw new Error(
      pickLang(
        '.crx paketleri güvenli CRX3 imza doğrulaması desteklenmediği için engellendi. Doğrulanmış açık (unpacked) eklenti klasörü seçin.',
        '.crx packages are blocked because verified CRX3 signature validation is not supported here. Select a verified unpacked extension folder.'
      )
    )
  }
  return trimmed
}

export function workspaceExtensionPartitionForId(workspaceId: string): string {
  if (typeof workspaceId !== 'string' || !WORKSPACE_ID_RE.test(workspaceId)) {
    throw new Error('Invalid workspace ID')
  }
  return `persist:nitorel-workspace-${workspaceId}`
}

export function isValidExtensionUiRelPath(
  extensionId: string,
  relPath: unknown
): relPath is string {
  if (
    !EXTENSION_ID_RE.test(extensionId) ||
    typeof relPath !== 'string' ||
    !relPath ||
    relPath.startsWith('/') ||
    relPath.includes('\\') ||
    relPath.includes(':') ||
    relPath.split('/').some((part) => part === '..' || part === '.') ||
    /[?#%]/.test(relPath)
  ) {
    return false
  }
  try {
    const parsed = new URL(relPath, `chrome-extension://${extensionId}/`)
    return parsed.protocol === 'chrome-extension:' && parsed.hostname === extensionId
  } catch {
    return false
  }
}

export function extractExtensionUiPaths(
  extensionId: string,
  manifest: Record<string, unknown> | null | undefined
): { popupPath: string | null; optionsPath: string | null } {
  if (!manifest || typeof manifest !== 'object') {
    return { popupPath: null, optionsPath: null }
  }
  const action = manifest.action as { default_popup?: unknown } | undefined
  const browserAction = manifest.browser_action as { default_popup?: unknown } | undefined
  const pageAction = manifest.page_action as { default_popup?: unknown } | undefined
  const optionsUi = manifest.options_ui as { page?: unknown } | undefined

  const rawPopup =
    action?.default_popup ?? browserAction?.default_popup ?? pageAction?.default_popup
  const rawOptions = optionsUi?.page ?? manifest.options_page

  return {
    popupPath: isValidExtensionUiRelPath(extensionId, rawPopup) ? rawPopup : null,
    optionsPath: isValidExtensionUiRelPath(extensionId, rawOptions) ? rawOptions : null
  }
}

export function createEmptyWorkspaceExtensionsRegistry(): WorkspaceExtensionsRegistry {
  return { version: 1, byWorkspace: {} }
}

export function normalizeWorkspaceExtensionsRegistry(raw: unknown): WorkspaceExtensionsRegistry {
  const empty = createEmptyWorkspaceExtensionsRegistry()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return empty
  const input = raw as { byWorkspace?: unknown }
  if (
    !input.byWorkspace ||
    typeof input.byWorkspace !== 'object' ||
    Array.isArray(input.byWorkspace)
  ) {
    return empty
  }

  const byWorkspace: Record<string, PersistedWorkspaceExtension[]> = {}
  for (const [wsId, list] of Object.entries(input.byWorkspace as Record<string, unknown>)) {
    if (!WORKSPACE_ID_RE.test(wsId)) continue
    if (!Array.isArray(list)) continue
    const seenPaths = new Set<string>()
    const seenIds = new Set<string>()
    const cleaned: PersistedWorkspaceExtension[] = []
    for (const entry of list) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
      const rec = entry as Record<string, unknown>
      if (
        typeof rec.id !== 'string' ||
        !EXTENSION_ID_RE.test(rec.id) ||
        typeof rec.path !== 'string' ||
        !rec.path.trim() ||
        /\.crx$/i.test(rec.path.trim()) ||
        typeof rec.name !== 'string' ||
        !rec.name.trim() ||
        typeof rec.version !== 'string' ||
        !rec.version.trim() ||
        (rec.manifestVersion !== 2 && rec.manifestVersion !== 3)
      ) {
        continue
      }
      if (seenPaths.has(rec.path) || seenIds.has(rec.id)) continue
      const permissions = Array.isArray(rec.permissions)
        ? rec.permissions.filter((p): p is string => typeof p === 'string')
        : []
      seenPaths.add(rec.path)
      seenIds.add(rec.id)
      cleaned.push({
        id: rec.id,
        path: rec.path,
        name: rec.name.trim().slice(0, 120),
        version: rec.version.trim().slice(0, 40),
        manifestVersion: rec.manifestVersion,
        permissions: [...new Set(permissions)].sort(),
        installedAt:
          typeof rec.installedAt === 'string' && rec.installedAt.trim()
            ? rec.installedAt
            : new Date(0).toISOString()
      })
      if (cleaned.length >= MAX_EXTENSIONS_PER_WORKSPACE) break
    }
    if (cleaned.length > 0) {
      byWorkspace[wsId] = cleaned
    }
  }
  return { version: 1, byWorkspace }
}

export function upsertRegistryExtension(
  registry: WorkspaceExtensionsRegistry,
  workspaceId: string,
  entry: PersistedWorkspaceExtension
): WorkspaceExtensionsRegistry {
  workspaceExtensionPartitionForId(workspaceId)
  const existing = registry.byWorkspace[workspaceId] ?? []
  const filtered = existing.filter((item) => item.id !== entry.id && item.path !== entry.path)
  if (filtered.length >= MAX_EXTENSIONS_PER_WORKSPACE) {
    throw new Error(
      pickLang(
        `Bir çalışma alanında en çok ${MAX_EXTENSIONS_PER_WORKSPACE} eklenti yüklenebilir.`,
        `At most ${MAX_EXTENSIONS_PER_WORKSPACE} extensions can be loaded in a workspace.`
      )
    )
  }
  return {
    version: 1,
    byWorkspace: {
      ...registry.byWorkspace,
      [workspaceId]: [...filtered, entry]
    }
  }
}

export function removeRegistryExtension(
  registry: WorkspaceExtensionsRegistry,
  workspaceId: string,
  extensionId: string
): WorkspaceExtensionsRegistry {
  const existing = registry.byWorkspace[workspaceId]
  if (!existing) return registry
  const next = existing.filter((item) => item.id !== extensionId)
  const nextMap = { ...registry.byWorkspace }
  if (next.length > 0) nextMap[workspaceId] = next
  else delete nextMap[workspaceId]
  return { version: 1, byWorkspace: nextMap }
}

export function clearRegistryWorkspace(
  registry: WorkspaceExtensionsRegistry,
  workspaceId: string
): WorkspaceExtensionsRegistry {
  if (!(workspaceId in registry.byWorkspace)) return registry
  const nextMap = { ...registry.byWorkspace }
  delete nextMap[workspaceId]
  return { version: 1, byWorkspace: nextMap }
}
