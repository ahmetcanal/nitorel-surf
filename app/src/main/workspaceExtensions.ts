import { app, BrowserWindow, dialog, session, type Session } from 'electron'
import { open, readFile, realpath, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { pickLang } from '@deta/utils/i18n'
import { extensionPageUrl, inspectExtensionManifest } from './extensionLabPolicy'
import {
  WORKSPACE_EXTENSIONS_FILE,
  assertSupportedExtensionSourcePath,
  clearRegistryWorkspace,
  createEmptyWorkspaceExtensionsRegistry,
  extractExtensionUiPaths,
  normalizeWorkspaceExtensionsRegistry,
  removeRegistryExtension,
  upsertRegistryExtension,
  workspaceExtensionPartitionForId,
  type PersistedWorkspaceExtension,
  type WorkspaceExtensionSummary,
  type WorkspaceExtensionsRegistry
} from './workspaceExtensionsPolicy'
import type { WorkspaceSession } from './workspaceSessionPolicy'

const popupsByWorkspace = new Map<string, Set<BrowserWindow>>()
let registryCache: WorkspaceExtensionsRegistry | null = null
const busyWorkspaces = new Set<string>()

function registryFilePath(): string {
  return join(app.getPath('userData'), WORKSPACE_EXTENSIONS_FILE)
}

async function readRegistry(): Promise<WorkspaceExtensionsRegistry> {
  if (registryCache) return registryCache
  try {
    const raw = await readFile(registryFilePath(), 'utf8')
    registryCache = normalizeWorkspaceExtensionsRegistry(JSON.parse(raw))
  } catch {
    registryCache = createEmptyWorkspaceExtensionsRegistry()
  }
  return registryCache
}

async function saveRegistry(next: WorkspaceExtensionsRegistry): Promise<void> {
  registryCache = next
  const target = registryFilePath()
  const tmp = `${target}.tmp-${process.pid}-${Date.now()}`
  await writeFile(tmp, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 })
  await rename(tmp, target)
}

function getWorkspaceSession(workspaceId: string): Session {
  return session.fromPartition(workspaceExtensionPartitionForId(workspaceId))
}

async function readAndInspectUnpackedFolder(folderPath: string): Promise<{
  folder: string
  info: ReturnType<typeof inspectExtensionManifest>
}> {
  const checkedPath = assertSupportedExtensionSourcePath(folderPath)
  const folder = await realpath(checkedPath)
  const manifestPath = await realpath(join(folder, 'manifest.json'))
  if (dirname(manifestPath) !== folder) {
    throw new Error(
      pickLang(
        'manifest.json seçili eklenti klasörünün içinde olmalı.',
        'manifest.json must be inside the selected extension folder.'
      )
    )
  }
  const file = await open(manifestPath, 'r')
  let text: string
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > 256 * 1024) {
      throw new Error(pickLang('Geçersiz manifest.json dosyası.', 'Invalid manifest.json file.'))
    }
    text = await file.readFile('utf8')
    if (Buffer.byteLength(text) > 256 * 1024) {
      throw new Error(
        pickLang('manifest.json dosyası çok büyük.', 'manifest.json file is too large.')
      )
    }
  } finally {
    await file.close()
  }
  const info = inspectExtensionManifest(JSON.parse(text))
  return { folder, info }
}

function popupKey(workspaceId: string, extensionId: string): string {
  return `${workspaceId}:${extensionId}`
}

function closeExtensionPopups(workspaceId: string, extensionId: string): void {
  const key = popupKey(workspaceId, extensionId)
  const set = popupsByWorkspace.get(key)
  if (!set) return
  for (const win of set) {
    if (!win.isDestroyed()) win.close()
  }
  popupsByWorkspace.delete(key)
}

/**
 * Reloads persisted unpacked extensions exclusively into the target workspace's
 * isolated persistent session (`persist:nitorel-workspace-<id>`).
 */
export async function hydrateWorkspaceExtensions(
  workspaceId: string
): Promise<WorkspaceExtensionSummary[]> {
  workspaceExtensionPartitionForId(workspaceId)
  const registry = await readRegistry()
  const entries = registry.byWorkspace[workspaceId] ?? []
  if (!entries.length) return []

  const ses = getWorkspaceSession(workspaceId)
  let updatedRegistry = registry
  let changed = false

  for (const entry of entries) {
    const alreadyLoaded = ses.extensions
      .getAllExtensions()
      .find((ext) => ext.id === entry.id || ext.path === entry.path)
    if (alreadyLoaded) continue
    try {
      const { folder, info } = await readAndInspectUnpackedFolder(entry.path)
      const ext = await ses.extensions.loadExtension(folder, { allowFileAccess: false })
      if (
        ext.id !== entry.id ||
        info.version !== entry.version ||
        info.name !== entry.name ||
        folder !== entry.path
      ) {
        updatedRegistry = upsertRegistryExtension(updatedRegistry, workspaceId, {
          id: ext.id,
          path: folder,
          name: info.name,
          version: info.version,
          manifestVersion: info.manifestVersion,
          permissions: info.permissions,
          installedAt: entry.installedAt
        })
        changed = true
      }
    } catch {
      // Missing or now-invalid folder: keep startup healthy, do not crash.
    }
  }

  if (changed) {
    await saveRegistry(updatedRegistry).catch(() => {})
  }
  return listWorkspaceExtensions(workspaceId)
}

export async function listWorkspaceExtensions(
  workspaceId: string
): Promise<WorkspaceExtensionSummary[]> {
  workspaceExtensionPartitionForId(workspaceId)
  const registry = await readRegistry()
  const persisted = registry.byWorkspace[workspaceId] ?? []
  const ses = getWorkspaceSession(workspaceId)
  const loadedById = new Map(ses.extensions.getAllExtensions().map((ext) => [ext.id, ext]))

  const summaries: WorkspaceExtensionSummary[] = []
  const seenIds = new Set<string>()

  for (const item of persisted) {
    const live = loadedById.get(item.id)
    const uiPaths = extractExtensionUiPaths(
      item.id,
      live?.manifest as Record<string, unknown> | undefined
    )
    summaries.push({
      ...item,
      loaded: Boolean(live),
      popupPath: uiPaths.popupPath,
      optionsPath: uiPaths.optionsPath
    })
    seenIds.add(item.id)
  }

  for (const live of loadedById.values()) {
    if (seenIds.has(live.id)) continue
    const uiPaths = extractExtensionUiPaths(
      live.id,
      live.manifest as Record<string, unknown> | undefined
    )
    summaries.push({
      id: live.id,
      path: live.path,
      name: live.name,
      version: live.version,
      manifestVersion: live.manifest?.manifest_version === 2 ? 2 : 3,
      permissions: [],
      installedAt: new Date(0).toISOString(),
      loaded: true,
      popupPath: uiPaths.popupPath,
      optionsPath: uiPaths.optionsPath
    })
  }

  return summaries
}

export async function installWorkspaceExtension(
  parent: BrowserWindow,
  workspace: WorkspaceSession
): Promise<{
  ok: boolean
  cancelled?: boolean
  error?: string
  extensions: WorkspaceExtensionSummary[]
}> {
  workspaceExtensionPartitionForId(workspace.id)
  if (busyWorkspaces.has(workspace.id) || parent.isDestroyed()) {
    return { ok: false, cancelled: true, extensions: await listWorkspaceExtensions(workspace.id) }
  }
  busyWorkspaces.add(workspace.id)
  try {
    const picked = await dialog.showOpenDialog(parent, {
      title: pickLang(
        `${workspace.name} çalışma alanına açık (unpacked) eklenti klasörü seç`,
        `Select unpacked extension folder for workspace ${workspace.name}`
      ),
      properties: ['openDirectory']
    })
    if (picked.canceled || !picked.filePaths[0] || parent.isDestroyed()) {
      return { ok: false, cancelled: true, extensions: await listWorkspaceExtensions(workspace.id) }
    }

    const { folder, info } = await readAndInspectUnpackedFolder(picked.filePaths[0])
    const ses = getWorkspaceSession(workspace.id)
    if (ses.extensions.getAllExtensions().some((ext) => ext.path === folder)) {
      return {
        ok: false,
        error: pickLang(
          'Bu eklenti klasörü bu çalışma alanında zaten yüklü. Güncellemek için önce kaldır.',
          'This extension folder is already loaded in this workspace. Remove it first to update.'
        ),
        extensions: await listWorkspaceExtensions(workspace.id)
      }
    }

    const confirm = await dialog.showMessageBox(parent, {
      type: 'warning',
      title: pickLang(
        `${workspace.name} · Eklenti Yükleme Onayı`,
        `${workspace.name} · Confirm Extension Installation`
      ),
      message: `${info.name} ${info.version} (MV${info.manifestVersion})`,
      detail: pickLang(
        `Hedef çalışma alanı: ${workspace.name} (yalıtılmış kalıcı oturum)\n` +
          `Bildirilen izinler ve site eşleşmeleri:\n` +
          `${info.permissions.join('\n').slice(0, 5000) || 'Yok'}\n\n` +
          `Bu eklenti yalnızca "${workspace.name}" çalışma alanının kalıcı oturumunda çalışır; ` +
          `diğer çalışma alanlarına veya genel ana oturuma erişmez. ` +
          `Electron MV3 declarativeNetRequest ve bazı Chrome API'leri desteklenmeyebilir.`,
        `Target workspace: ${workspace.name} (isolated persistent session)\n` +
          `Declared permissions and host matches:\n` +
          `${info.permissions.join('\n').slice(0, 5000) || 'None'}\n\n` +
          `This extension runs only in the persistent session for workspace "${workspace.name}"; ` +
          `it cannot access other workspaces or the main session. ` +
          `Electron MV3 declarativeNetRequest and some Chrome APIs may not be supported.`
      ),
      buttons: [pickLang('Vazgeç', 'Cancel'), pickLang('Bu Alana Yükle', 'Load into Workspace')],
      defaultId: 0,
      cancelId: 0
    })

    if (confirm.response !== 1 || parent.isDestroyed()) {
      return { ok: false, cancelled: true, extensions: await listWorkspaceExtensions(workspace.id) }
    }

    const ext = await ses.extensions.loadExtension(folder, { allowFileAccess: false })
    const entry: PersistedWorkspaceExtension = {
      id: ext.id,
      path: folder,
      name: info.name,
      version: info.version,
      manifestVersion: info.manifestVersion,
      permissions: info.permissions,
      installedAt: new Date().toISOString()
    }
    const registry = await readRegistry()
    await saveRegistry(upsertRegistryExtension(registry, workspace.id, entry))
    return { ok: true, extensions: await listWorkspaceExtensions(workspace.id) }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      extensions: await listWorkspaceExtensions(workspace.id)
    }
  } finally {
    busyWorkspaces.delete(workspace.id)
  }
}

export async function removeWorkspaceExtension(
  workspaceId: string,
  extensionId: string
): Promise<{ ok: boolean; extensions: WorkspaceExtensionSummary[] }> {
  workspaceExtensionPartitionForId(workspaceId)
  if (!/^[a-p]{32}$/.test(extensionId)) {
    return { ok: false, extensions: await listWorkspaceExtensions(workspaceId) }
  }
  closeExtensionPopups(workspaceId, extensionId)
  const ses = getWorkspaceSession(workspaceId)
  if (ses.extensions.getExtension(extensionId)) {
    ses.extensions.removeExtension(extensionId)
  }
  const registry = await readRegistry()
  await saveRegistry(removeRegistryExtension(registry, workspaceId, extensionId))
  return { ok: true, extensions: await listWorkspaceExtensions(workspaceId) }
}

export async function clearWorkspaceExtensions(workspaceId: string): Promise<void> {
  workspaceExtensionPartitionForId(workspaceId)
  const ses = getWorkspaceSession(workspaceId)
  for (const ext of ses.extensions.getAllExtensions()) {
    closeExtensionPopups(workspaceId, ext.id)
    ses.extensions.removeExtension(ext.id)
  }
  const registry = await readRegistry()
  await saveRegistry(clearRegistryWorkspace(registry, workspaceId))
}

export function openWorkspaceExtensionPage(
  parent: BrowserWindow,
  workspaceId: string,
  extensionId: string,
  relPath: unknown
): boolean {
  workspaceExtensionPartitionForId(workspaceId)
  const url = extensionPageUrl(extensionId, relPath)
  const ses = getWorkspaceSession(workspaceId)
  if (!url || !ses.extensions.getExtension(extensionId) || parent.isDestroyed()) return false

  const win = new BrowserWindow({
    parent,
    width: 480,
    height: 650,
    title: pickLang('Çalışma Alanı Eklentisi', 'Workspace Extension'),
    webPreferences: {
      session: ses,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false
    }
  })
  win.removeMenu()
  const contents = win.webContents
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-attach-webview', (event) => event.preventDefault())
  const allowExtensionOrigin = (candidate: string): boolean => {
    try {
      const parsed = new URL(candidate)
      return parsed.protocol === 'chrome-extension:' && parsed.hostname === extensionId
    } catch {
      return false
    }
  }
  contents.on('will-navigate', (event, target) => {
    if (!allowExtensionOrigin(target)) event.preventDefault()
  })
  contents.on('will-redirect', (event, target) => {
    if (!allowExtensionOrigin(target)) event.preventDefault()
  })

  const key = popupKey(workspaceId, extensionId)
  let set = popupsByWorkspace.get(key)
  if (!set) {
    set = new Set()
    popupsByWorkspace.set(key, set)
  }
  set.add(win)
  win.on('closed', () => {
    set?.delete(win)
    if (!set?.size) popupsByWorkspace.delete(key)
  })
  void win.loadURL(url).catch(() => {})
  return true
}
