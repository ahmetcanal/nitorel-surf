import { app, BrowserWindow, dialog, ipcMain, screen, session, type Session } from 'electron'
import {
  cp,
  mkdir,
  mkdtemp,
  open,
  readFile,
  realpath,
  rename,
  rm,
  writeFile
} from 'node:fs/promises'
import { dirname, extname, join, resolve, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { IPC_EVENTS_MAIN } from '@deta/services/ipc'
import { pickLang } from '@deta/utils/i18n'
import { extensionPageUrl, inspectExtensionManifest } from './extensionLabPolicy'
import { extractExtensionUiPaths } from './workspaceExtensionsPolicy'
import {
  BROWSER_EXTENSIONS_DIR,
  BROWSER_EXTENSIONS_FILE,
  COMPAT_CHROME_PROD_VERSION,
  EXTENSION_COMPAT_SHIM_FILE,
  EXTENSION_COMPAT_SHIM_SOURCE,
  EXTENSION_ID_RE,
  MAX_BROWSER_EXTENSIONS,
  MAX_CRX_DOWNLOAD_BYTES,
  buildChromeWebStoreCrxUrl,
  buildExtensionServiceWorkerShim,
  createEmptyBrowserExtensionsRegistry,
  extractChromeWebStoreExtensionId,
  hardenExtensionManifestForSurf,
  isMinimumChromeVersionExceeding,
  normalizeBrowserExtensionsRegistry,
  removeBrowserExtensionEntry,
  updateBrowserExtensionFlags,
  upsertBrowserExtension,
  type BrowserExtensionSummary,
  type BrowserExtensionsRegistry,
  type PersistedBrowserExtension
} from './chromeWebStorePolicy'
import { extractVerifiedCrxZip, verifyCrx3Buffer } from './crx3Verifier'
import { getActiveViewWebContents, getMainWindow } from './mainWindow'
import { getSettingsWindow } from './settingsWindow'
import { normalizeElectronUserAgent } from './utils'

const HORIZON_PARTITION = 'persist:horizon'
const CWS_FETCH_PARTITION = 'nitorel-cws-fetch'
const MAX_ICON_BYTES = 128 * 1024

let registryCache: BrowserExtensionsRegistry | null = null
let installBusy = false
let popupIpcRegistered = false

const activePopups = new Map<string, BrowserWindow>()
const popupWebContentsIds = new Set<number>()
const iconCache = new Map<string, string | null>()

function getHorizonSession(): Session {
  return session.fromPartition(HORIZON_PARTITION)
}

function registryFilePath(): string {
  return join(app.getPath('userData'), BROWSER_EXTENSIONS_FILE)
}

function managedExtensionsRoot(): string {
  return join(app.getPath('userData'), BROWSER_EXTENSIONS_DIR)
}

function broadcastExtensionsChanged(): void {
  void listBrowserExtensions()
    .then((extensions) => {
      const mainWin = getMainWindow()
      if (mainWin && !mainWin.isDestroyed() && !mainWin.webContents.isDestroyed()) {
        mainWin.webContents.send('browser-extensions:changed', extensions)
      }
      const settingsWin = getSettingsWindow()
      if (settingsWin && !settingsWin.isDestroyed() && !settingsWin.webContents.isDestroyed()) {
        settingsWin.webContents.send('browser-extensions:changed', extensions)
      }
    })
    .catch(() => {})
}

async function readRegistry(): Promise<BrowserExtensionsRegistry> {
  if (registryCache) return registryCache
  try {
    const raw = await readFile(registryFilePath(), 'utf8')
    registryCache = normalizeBrowserExtensionsRegistry(JSON.parse(raw))
  } catch {
    registryCache = createEmptyBrowserExtensionsRegistry()
  }
  return registryCache
}

async function saveRegistry(next: BrowserExtensionsRegistry): Promise<void> {
  registryCache = next
  const target = registryFilePath()
  const tmp = `${target}.tmp-${process.pid}-${Date.now()}`
  await writeFile(tmp, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 })
  await rename(tmp, target)
}

async function resolveLocalizedName(
  extDir: string,
  rawName: string,
  defaultLocale?: string
): Promise<string> {
  const match = rawName.match(/^__MSG_([A-Za-z0-9_@]+)__$/)
  if (!match) return rawName
  const key = match[1]
  const locales = [
    ...new Set([pickLang('tr', 'en'), defaultLocale || 'en', 'en', 'en_US'].filter(Boolean))
  ]
  for (const locale of locales) {
    try {
      const msgPath = join(extDir, '_locales', locale, 'messages.json')
      const content = JSON.parse(await readFile(msgPath, 'utf8')) as Record<
        string,
        { message?: string }
      >
      const found =
        content[key]?.message ??
        Object.entries(content).find(([k]) => k.toLowerCase() === key.toLowerCase())?.[1]?.message
      if (typeof found === 'string' && found.trim()) {
        return found.trim().slice(0, 120)
      }
    } catch {
      // try next locale
    }
  }
  return rawName
}

async function readManifestFromDir(dirPath: string): Promise<{
  rawManifest: Record<string, unknown>
  info: ReturnType<typeof inspectExtensionManifest>
  displayName: string
}> {
  const folder = await realpath(dirPath)
  const manifestPath = await realpath(join(folder, 'manifest.json'))
  if (dirname(manifestPath) !== folder) {
    throw new Error(
      pickLang(
        'manifest.json eklenti klasörünün kökünde olmalıdır.',
        'manifest.json must be at the root of the extension folder.'
      )
    )
  }
  const file = await open(manifestPath, 'r')
  let text: string
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > 512 * 1024) {
      throw new Error(
        pickLang(
          'Geçersiz veya çok büyük manifest.json dosyası.',
          'Invalid or oversized manifest.json file.'
        )
      )
    }
    text = await file.readFile('utf8')
  } finally {
    await file.close()
  }
  const rawManifest = JSON.parse(text) as Record<string, unknown>
  const info = inspectExtensionManifest(rawManifest)
  const defaultLocale =
    typeof rawManifest.default_locale === 'string' ? rawManifest.default_locale : undefined
  const displayName = await resolveLocalizedName(folder, info.name, defaultLocale)
  return { rawManifest, info, displayName }
}

async function readExtensionIconDataUrl(
  extDir: string,
  manifest: Record<string, unknown> | undefined
): Promise<string | null> {
  if (!manifest) return null
  const cacheKey = `${extDir}:${String(manifest.version ?? '')}`
  if (iconCache.has(cacheKey)) return iconCache.get(cacheKey) ?? null

  const pickFromMap = (map: unknown): string | null => {
    if (typeof map === 'string' && map.trim()) return map.trim()
    if (!map || typeof map !== 'object') return null
    const rec = map as Record<string, unknown>
    for (const size of ['32', '48', '64', '128', '24', '16']) {
      if (typeof rec[size] === 'string' && (rec[size] as string).trim()) {
        return (rec[size] as string).trim()
      }
    }
    for (const val of Object.values(rec)) {
      if (typeof val === 'string' && val.trim()) return val.trim()
    }
    return null
  }

  const action = manifest.action as { default_icon?: unknown } | undefined
  const browserAction = manifest.browser_action as { default_icon?: unknown } | undefined
  const relIcon =
    pickFromMap(action?.default_icon) ??
    pickFromMap(browserAction?.default_icon) ??
    pickFromMap(manifest.icons)

  if (!relIcon || relIcon.includes('..') || relIcon.startsWith('/')) {
    iconCache.set(cacheKey, null)
    return null
  }

  try {
    const root = resolve(extDir)
    const iconPath = resolve(root, relIcon)
    if (!iconPath.startsWith(root + sep)) {
      iconCache.set(cacheKey, null)
      return null
    }
    const buf = await readFile(iconPath)
    if (buf.length === 0 || buf.length > MAX_ICON_BYTES) {
      iconCache.set(cacheKey, null)
      return null
    }
    const ext = extname(iconPath).toLowerCase()
    const mime =
      ext === '.svg'
        ? 'image/svg+xml'
        : ext === '.jpg' || ext === '.jpeg'
          ? 'image/jpeg'
          : ext === '.webp'
            ? 'image/webp'
            : 'image/png'
    const dataUrl = `data:${mime};base64,${buf.toString('base64')}`
    iconCache.set(cacheKey, dataUrl)
    return dataUrl
  } catch {
    iconCache.set(cacheKey, null)
    return null
  }
}

function closeExtensionPopup(extensionId: string): void {
  const existing = activePopups.get(extensionId)
  if (existing && !existing.isDestroyed()) {
    existing.close()
  }
  activePopups.delete(extensionId)
}

function closeAllExtensionPopups(): void {
  for (const [id, win] of activePopups.entries()) {
    if (!win.isDestroyed()) win.close()
    activePopups.delete(id)
  }
}

async function confirmExtensionInstallDialog(
  parent: BrowserWindow,
  params: {
    displayName: string
    version: string
    manifestVersion: 2 | 3
    permissions: string[]
    sourceLabel: string
    verifiedCrypto: boolean
    compatWarning?: string | null
  }
): Promise<boolean> {
  const permsText =
    params.permissions.length > 0
      ? params.permissions.join(', ')
      : pickLang('Özel izin bildirilmedi', 'No special permissions declared')
  const detailLines = [
    pickLang(`Kaynak: ${params.sourceLabel}`, `Source: ${params.sourceLabel}`),
    pickLang(
      `Sürüm: ${params.version} (Manifest v${params.manifestVersion})`,
      `Version: ${params.version} (Manifest v${params.manifestVersion})`
    ),
    params.verifiedCrypto
      ? pickLang(
          'İmza: CRX3 kriptografik yayıncı imzası doğrulandı.',
          'Signature: CRX3 cryptographic publisher signature verified.'
        )
      : pickLang('İmza: Yerel açık klasör (paketlenmemiş).', 'Signature: Local unpacked folder.'),
    pickLang(`Bildirilen izinler: ${permsText}`, `Declared permissions: ${permsText}`),
    ...(params.compatWarning ? ['', params.compatWarning] : []),
    '',
    pickLang(
      'Koruma: *.nitorel.com ve *.nitorel.surf sayfaları bu eklentiden otomatik olarak hariç tutulur; dosya sistemi (file://) erişimi kapalıdır.',
      'Protection: *.nitorel.com and *.nitorel.surf pages are automatically excluded from this extension; filesystem (file://) access is disabled.'
    )
  ]

  const res = await dialog.showMessageBox(parent, {
    type: 'question',
    buttons: [pickLang('İptal', 'Cancel'), pickLang('Eklentiyi Kur', 'Install Extension')],
    defaultId: 0,
    cancelId: 0,
    title: pickLang('Chrome Eklentisi Kur', 'Install Chrome Extension'),
    message: pickLang(
      `"${params.displayName}" eklentisini Nitorel Surf’e kurmak istiyor musun?`,
      `Install "${params.displayName}" in Nitorel Surf?`
    ),
    detail: detailLines.join('\n')
  })
  return res.response === 1
}

async function fetchCrx3Package(
  fetchSession: Session,
  ua: string,
  extensionId: string,
  prodVersion: string
): Promise<{ status: number; buf: Buffer | null }> {
  const crxUrl = buildChromeWebStoreCrxUrl(extensionId, prodVersion)
  const response = await fetchSession.fetch(crxUrl, {
    method: 'GET',
    redirect: 'follow',
    credentials: 'omit',
    headers: {
      'User-Agent': ua,
      Accept: 'application/x-chrome-extension,application/octet-stream,*/*'
    }
  })

  if (response.status === 204) {
    return { status: 204, buf: null }
  }

  if (!response.ok) {
    throw new Error(
      pickLang(
        `Chrome Web Mağazası eklentiyi döndürmedi (HTTP ${response.status}). Eklenti kaldırılmış, ücretli veya bölge kısıtlı olabilir.`,
        `Chrome Web Store did not return the extension (HTTP ${response.status}). It may be removed, paid, or region-restricted.`
      )
    )
  }

  const contentLength = Number(response.headers.get('content-length') || '0')
  if (Number.isFinite(contentLength) && contentLength > MAX_CRX_DOWNLOAD_BYTES) {
    throw new Error(
      pickLang(
        'Eklenti paketi 50 MB boyut sınırını aşıyor.',
        'Extension package exceeds the 50 MB size limit.'
      )
    )
  }

  const arrayBuf = await response.arrayBuffer()
  const buf = Buffer.from(arrayBuf)
  if (buf.length > MAX_CRX_DOWNLOAD_BYTES) {
    throw new Error(
      pickLang(
        'Eklenti paketi 50 MB boyut sınırını aşıyor.',
        'Extension package exceeds the 50 MB size limit.'
      )
    )
  }
  return { status: response.status, buf: buf.length > 0 ? buf : null }
}

async function downloadCrx3FromWebStore(extensionId: string): Promise<Buffer> {
  const chromeVer = process.versions.chrome || '148.0.7778.280'
  const fetchSession = session.fromPartition(CWS_FETCH_PARTITION, { cache: false })
  const ua = normalizeElectronUserAgent(fetchSession.getUserAgent(), false)

  const primary = await fetchCrx3Package(fetchSession, ua, extensionId, chromeVer)
  if (primary.buf) {
    return primary.buf
  }

  // Google returns HTTP 204 No Content when an extension's `minimum_chrome_version`
  // is newer than Electron's bundled Chromium. Retry once with a compatibility
  // version so the signed CRX3 can still be verified and loaded in compat mode.
  const fallback = await fetchCrx3Package(fetchSession, ua, extensionId, COMPAT_CHROME_PROD_VERSION)
  if (fallback.buf) {
    return fallback.buf
  }

  if (primary.status === 204 || fallback.status === 204) {
    throw new Error(
      pickLang(
        'Chrome Web Mağazası bu eklenti için indirilebilir CRX3 paketi döndürmedi (HTTP 204). Eklenti Manifest v2 nedeniyle mağazadan kaldırılmış, ücretli veya bölge kısıtlı olabilir; istersen .crx veya klasör olarak kurabilirsin.',
        'Chrome Web Store did not return a downloadable CRX3 package for this extension (HTTP 204). It may be removed due to Manifest v2, paid, or region-restricted; you can install it from a .crx file or unpacked folder instead.'
      )
    )
  }

  throw new Error(
    pickLang(
      'İndirilen CRX3 paketi boş veya geçersiz.',
      'Downloaded CRX3 package is empty or invalid.'
    )
  )
}

async function installExtensionCompatShims(
  extDir: string,
  rawManifest: Record<string, unknown>
): Promise<{ serviceWorkerShimPath: string | null }> {
  const root = resolve(extDir)
  const shimPath = resolve(root, EXTENSION_COMPAT_SHIM_FILE)
  if (!shimPath.startsWith(root + sep)) {
    throw new Error(
      pickLang('Geçersiz eklenti uyumluluk yolu.', 'Invalid extension compatibility path.')
    )
  }
  await writeFile(shimPath, EXTENSION_COMPAT_SHIM_SOURCE, 'utf8')

  let serviceWorkerShimPath: string | null = null
  const bg = rawManifest.background as { service_worker?: unknown; type?: unknown } | undefined
  if (bg && typeof bg.service_worker === 'string' && bg.service_worker.trim()) {
    const built = buildExtensionServiceWorkerShim(bg.service_worker, bg.type === 'module')
    if (built) {
      const targetSwPath = resolve(root, built.shimRelPath)
      if (targetSwPath.startsWith(root + sep)) {
        await mkdir(dirname(targetSwPath), { recursive: true })
        await writeFile(targetSwPath, built.content, 'utf8')
        serviceWorkerShimPath = built.shimRelPath
      }
    }
  }

  return { serviceWorkerShimPath }
}

async function finalizeStagedExtensionInstall(params: {
  parent: BrowserWindow
  stagedDir: string
  source: 'webstore' | 'crx' | 'unpacked'
  sourceLabel: string
  sourceUrl?: string
  verifiedCrypto: boolean
  expectedId?: string
  crxPublicKeyBase64?: string
}): Promise<{
  ok: boolean
  cancelled?: boolean
  error?: string
  extension?: BrowserExtensionSummary
  extensions: BrowserExtensionSummary[]
}> {
  const registry = await readRegistry()
  if (registry.extensions.length >= MAX_BROWSER_EXTENSIONS) {
    return {
      ok: false,
      error: pickLang(
        `En çok ${MAX_BROWSER_EXTENSIONS} Chrome eklentisi kurulabilir.`,
        `At most ${MAX_BROWSER_EXTENSIONS} Chrome extensions can be installed.`
      ),
      extensions: await listBrowserExtensions()
    }
  }

  const currentChromeVer = process.versions.chrome || '148.0.7778.280'
  const { rawManifest, info, displayName } = await readManifestFromDir(params.stagedDir)
  const rawMinChrome =
    typeof rawManifest.minimum_chrome_version === 'string'
      ? rawManifest.minimum_chrome_version.trim()
      : ''
  const compatWarning = isMinimumChromeVersionExceeding(rawMinChrome, currentChromeVer)
    ? pickLang(
        `Uyumluluk notu: Bu eklenti Chrome ${rawMinChrome}+ istiyor (Surf Chromium ${currentChromeVer.split('.')[0]}). Uyumluluk modunda kurulacak; çok yeni Chrome API’leri kısıtlı çalışabilir.`,
        `Compatibility note: This extension requires Chrome ${rawMinChrome}+ (Surf runs Chromium ${currentChromeVer.split('.')[0]}). It will be installed in compatibility mode; very new Chrome APIs may be limited.`
      )
    : null

  const approved = await confirmExtensionInstallDialog(params.parent, {
    displayName,
    version: info.version,
    manifestVersion: info.manifestVersion,
    permissions: info.permissions,
    sourceLabel: params.sourceLabel,
    verifiedCrypto: params.verifiedCrypto,
    compatWarning
  })
  if (!approved) {
    return { ok: false, cancelled: true, extensions: await listBrowserExtensions() }
  }

  // Install Electron Chrome API compatibility shims (chrome.storage.sync -> local, etc.),
  // harden manifest so third-party extensions cannot touch *.nitorel.com / *.nitorel.surf,
  // preserve canonical Chrome Web Store ID via verified CRX3 SPKI key, and relax newer
  // minimum_chrome_version declarations when needed for Electron's Chromium runtime.
  const { serviceWorkerShimPath } = await installExtensionCompatShims(params.stagedDir, rawManifest)
  const hardened = hardenExtensionManifestForSurf(rawManifest, {
    currentChromeVersion: currentChromeVer,
    crxPublicKeyBase64: params.crxPublicKeyBase64,
    injectCompatShim: true,
    serviceWorkerShimPath
  })
  await writeFile(
    join(params.stagedDir, 'manifest.json'),
    JSON.stringify(hardened, null, 2),
    'utf8'
  )

  const root = managedExtensionsRoot()
  await mkdir(root, { recursive: true })

  // Temporary load to obtain canonical Electron extension ID when installing unpacked without CRX ID.
  const folderName =
    params.expectedId && EXTENSION_ID_RE.test(params.expectedId)
      ? params.expectedId
      : `unpacked-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const finalDir = resolve(root, folderName)
  if (!finalDir.startsWith(root + sep)) {
    throw new Error(
      pickLang('Geçersiz eklenti hedef dizini.', 'Invalid extension target directory.')
    )
  }

  const ses = getHorizonSession()
  if (params.expectedId && ses.extensions.getExtension(params.expectedId)) {
    closeExtensionPopup(params.expectedId)
    ses.extensions.removeExtension(params.expectedId)
  }

  await rm(finalDir, { recursive: true, force: true })
  await cp(params.stagedDir, finalDir, { recursive: true })

  const loaded = await ses.extensions.loadExtension(finalDir, { allowFileAccess: false })
  iconCache.clear()

  const persisted: PersistedBrowserExtension = {
    id: loaded.id,
    path: finalDir,
    name: displayName,
    version: info.version,
    manifestVersion: info.manifestVersion,
    permissions: info.permissions,
    enabled: true,
    pinned: true,
    source: params.source,
    ...(params.sourceUrl ? { sourceUrl: params.sourceUrl } : {}),
    installedAt: new Date().toISOString()
  }

  const updated = upsertBrowserExtension(await readRegistry(), persisted)
  await saveRegistry(updated)
  broadcastExtensionsChanged()

  const extensions = await listBrowserExtensions()
  const summary = extensions.find((e) => e.id === loaded.id)
  return { ok: true, extension: summary, extensions }
}

/**
 * Hydrates persisted enabled Chrome extensions into `persist:horizon` on startup.
 * Keeps dedicated/isolated partitions (`persist:nitorel-workspace-*`, `persist:nitorel-extension-lab`,
 * `nitorel-local-document-*`) completely untouched.
 */
export async function hydrateBrowserExtensions(): Promise<BrowserExtensionSummary[]> {
  setupBrowserExtensionPopupBridgeIpc()
  const registry = await readRegistry()
  if (registry.extensions.length === 0) return []

  const ses = getHorizonSession()
  for (const entry of registry.extensions) {
    if (!entry.enabled) continue
    if (ses.extensions.getExtension(entry.id)) continue
    try {
      const { rawManifest } = await readManifestFromDir(entry.path)
      const { serviceWorkerShimPath } = await installExtensionCompatShims(entry.path, rawManifest)
      const hardened = hardenExtensionManifestForSurf(rawManifest, {
        currentChromeVersion: process.versions.chrome || '148.0.7778.280',
        injectCompatShim: true,
        serviceWorkerShimPath
      })
      if (JSON.stringify(hardened) !== JSON.stringify(rawManifest)) {
        await writeFile(
          join(entry.path, 'manifest.json'),
          JSON.stringify(hardened, null, 2),
          'utf8'
        )
      }
      await ses.extensions.loadExtension(entry.path, { allowFileAccess: false })
    } catch (err) {
      console.warn('[BrowserExtensions] Failed to hydrate extension:', entry.id, err)
    }
  }
  return listBrowserExtensions()
}

export async function listBrowserExtensions(): Promise<BrowserExtensionSummary[]> {
  const registry = await readRegistry()
  const ses = getHorizonSession()
  const results: BrowserExtensionSummary[] = []

  for (const entry of registry.extensions) {
    const loadedExt = ses.extensions.getExtension(entry.id)
    let manifest = loadedExt?.manifest as Record<string, unknown> | undefined
    if (!manifest) {
      try {
        manifest = JSON.parse(await readFile(join(entry.path, 'manifest.json'), 'utf8')) as Record<
          string,
          unknown
        >
      } catch {
        manifest = undefined
      }
    }
    const ui = extractExtensionUiPaths(entry.id, manifest)
    const iconDataUrl = await readExtensionIconDataUrl(entry.path, manifest)
    results.push({
      ...entry,
      loaded: Boolean(loadedExt),
      popupPath: ui.popupPath,
      optionsPath: ui.optionsPath,
      iconDataUrl
    })
  }
  return results
}

export async function installExtensionFromChromeWebStore(
  parent: BrowserWindow,
  rawUrlOrId: string
): Promise<{
  ok: boolean
  cancelled?: boolean
  error?: string
  extension?: BrowserExtensionSummary
  extensions: BrowserExtensionSummary[]
}> {
  if (installBusy) {
    return {
      ok: false,
      error: pickLang(
        'Başka bir eklenti kurulumu zaten devam ediyor.',
        'Another extension installation is already in progress.'
      ),
      extensions: await listBrowserExtensions()
    }
  }
  const extensionId = extractChromeWebStoreExtensionId(rawUrlOrId)
  if (!extensionId) {
    return {
      ok: false,
      error: pickLang(
        'Geçerli bir Chrome Web Mağazası bağlantısı veya 32 karakterlik eklenti kimliği girin.',
        'Enter a valid Chrome Web Store link or 32-character extension ID.'
      ),
      extensions: await listBrowserExtensions()
    }
  }

  installBusy = true
  const stageDir = await mkdtemp(join(tmpdir(), 'nitorel-cws-'))
  try {
    const crxBytes = await downloadCrx3FromWebStore(extensionId)
    const verified = verifyCrx3Buffer(crxBytes, extensionId)
    await extractVerifiedCrxZip(verified.zipBytes, stageDir)
    return await finalizeStagedExtensionInstall({
      parent,
      stagedDir: stageDir,
      source: 'webstore',
      sourceLabel: pickLang(
        `Chrome Web Mağazası (${extensionId})`,
        `Chrome Web Store (${extensionId})`
      ),
      sourceUrl: `https://chromewebstore.google.com/detail/${extensionId}`,
      verifiedCrypto: true,
      expectedId: verified.extensionId,
      crxPublicKeyBase64: verified.publicKeyBase64
    })
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : pickLang(
              'Chrome Web Mağazası kurulumu başarısız.',
              'Chrome Web Store installation failed.'
            ),
      extensions: await listBrowserExtensions()
    }
  } finally {
    installBusy = false
    await rm(stageDir, { recursive: true, force: true }).catch(() => {})
  }
}

export async function installExtensionFromCrxFile(parent: BrowserWindow): Promise<{
  ok: boolean
  cancelled?: boolean
  error?: string
  extension?: BrowserExtensionSummary
  extensions: BrowserExtensionSummary[]
}> {
  if (installBusy) {
    return {
      ok: false,
      error: pickLang(
        'Başka bir eklenti kurulumu zaten devam ediyor.',
        'Another extension installation is already in progress.'
      ),
      extensions: await listBrowserExtensions()
    }
  }
  installBusy = true
  const stageDir = await mkdtemp(join(tmpdir(), 'nitorel-crx-'))
  try {
    const pick = await dialog.showOpenDialog(parent, {
      title: pickLang('Doğrulanmış Chrome .crx Dosyası Seç', 'Select Verified Chrome .crx File'),
      properties: ['openFile'],
      filters: [
        {
          name: pickLang('Chrome Eklentisi (.crx)', 'Chrome Extension (.crx)'),
          extensions: ['crx']
        }
      ]
    })
    if (pick.canceled || !pick.filePaths[0]) {
      return { ok: false, cancelled: true, extensions: await listBrowserExtensions() }
    }
    const crxPath = pick.filePaths[0]
    const crxBytes = await readFile(crxPath)
    if (crxBytes.length > MAX_CRX_DOWNLOAD_BYTES) {
      throw new Error(
        pickLang(
          'CRX dosyası 50 MB boyut sınırını aşıyor.',
          'CRX file exceeds the 50 MB size limit.'
        )
      )
    }
    const verified = verifyCrx3Buffer(crxBytes)
    await extractVerifiedCrxZip(verified.zipBytes, stageDir)
    return await finalizeStagedExtensionInstall({
      parent,
      stagedDir: stageDir,
      source: 'crx',
      sourceLabel: pickLang(
        `Yerel CRX3 paketi (${verified.extensionId})`,
        `Local CRX3 package (${verified.extensionId})`
      ),
      verifiedCrypto: true,
      expectedId: verified.extensionId,
      crxPublicKeyBase64: verified.publicKeyBase64
    })
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : pickLang(
              'CRX3 eklentisi doğrulanamadı veya kurulamadı.',
              'Could not verify or install CRX3 extension.'
            ),
      extensions: await listBrowserExtensions()
    }
  } finally {
    installBusy = false
    await rm(stageDir, { recursive: true, force: true }).catch(() => {})
  }
}

export async function installExtensionFromUnpackedFolder(parent: BrowserWindow): Promise<{
  ok: boolean
  cancelled?: boolean
  error?: string
  extension?: BrowserExtensionSummary
  extensions: BrowserExtensionSummary[]
}> {
  if (installBusy) {
    return {
      ok: false,
      error: pickLang(
        'Başka bir eklenti kurulumu zaten devam ediyor.',
        'Another extension installation is already in progress.'
      ),
      extensions: await listBrowserExtensions()
    }
  }
  installBusy = true
  const stageDir = await mkdtemp(join(tmpdir(), 'nitorel-unpacked-'))
  try {
    const pick = await dialog.showOpenDialog(parent, {
      title: pickLang(
        'Paketlenmemiş (Unpacked) Chrome Eklenti Klasörü Seç',
        'Select Unpacked Chrome Extension Folder'
      ),
      properties: ['openDirectory']
    })
    if (pick.canceled || !pick.filePaths[0]) {
      return { ok: false, cancelled: true, extensions: await listBrowserExtensions() }
    }
    const sourceDir = await realpath(pick.filePaths[0])
    await readManifestFromDir(sourceDir)
    await cp(sourceDir, stageDir, { recursive: true })
    return await finalizeStagedExtensionInstall({
      parent,
      stagedDir: stageDir,
      source: 'unpacked',
      sourceLabel: pickLang(`Yerel klasör (${sourceDir})`, `Local folder (${sourceDir})`),
      verifiedCrypto: false
    })
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : pickLang('Eklenti klasörü yüklenemedi.', 'Could not load extension folder.'),
      extensions: await listBrowserExtensions()
    }
  } finally {
    installBusy = false
    await rm(stageDir, { recursive: true, force: true }).catch(() => {})
  }
}

export async function setBrowserExtensionEnabled(
  extensionId: string,
  enabled: boolean
): Promise<{ ok: boolean; error?: string; extensions: BrowserExtensionSummary[] }> {
  if (!EXTENSION_ID_RE.test(extensionId)) {
    return {
      ok: false,
      error: pickLang('Geçersiz eklenti kimliği.', 'Invalid extension ID.'),
      extensions: await listBrowserExtensions()
    }
  }
  const registry = await readRegistry()
  const entry = registry.extensions.find((e) => e.id === extensionId)
  if (!entry) {
    return {
      ok: false,
      error: pickLang('Eklenti bulunamadı.', 'Extension not found.'),
      extensions: await listBrowserExtensions()
    }
  }

  const ses = getHorizonSession()
  try {
    if (!enabled) {
      closeExtensionPopup(extensionId)
      if (ses.extensions.getExtension(extensionId)) {
        ses.extensions.removeExtension(extensionId)
      }
    } else if (!ses.extensions.getExtension(extensionId)) {
      await ses.extensions.loadExtension(entry.path, { allowFileAccess: false })
    }
    await saveRegistry(updateBrowserExtensionFlags(registry, extensionId, { enabled }))
    broadcastExtensionsChanged()
    return { ok: true, extensions: await listBrowserExtensions() }
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : pickLang('Eklenti durumu değiştirilemedi.', 'Could not update extension state.'),
      extensions: await listBrowserExtensions()
    }
  }
}

export async function setBrowserExtensionPinned(
  extensionId: string,
  pinned: boolean
): Promise<{ ok: boolean; extensions: BrowserExtensionSummary[] }> {
  if (!EXTENSION_ID_RE.test(extensionId)) {
    return { ok: false, extensions: await listBrowserExtensions() }
  }
  const registry = await readRegistry()
  await saveRegistry(updateBrowserExtensionFlags(registry, extensionId, { pinned }))
  broadcastExtensionsChanged()
  return { ok: true, extensions: await listBrowserExtensions() }
}

export async function removeBrowserExtension(
  extensionId: string
): Promise<{ ok: boolean; extensions: BrowserExtensionSummary[] }> {
  if (!EXTENSION_ID_RE.test(extensionId)) {
    return { ok: false, extensions: await listBrowserExtensions() }
  }
  closeExtensionPopup(extensionId)
  const ses = getHorizonSession()
  if (ses.extensions.getExtension(extensionId)) {
    ses.extensions.removeExtension(extensionId)
  }

  const registry = await readRegistry()
  const entry = registry.extensions.find((e) => e.id === extensionId)
  await saveRegistry(removeBrowserExtensionEntry(registry, extensionId))

  if (entry) {
    const root = resolve(managedExtensionsRoot())
    const target = resolve(entry.path)
    if (target.startsWith(root + sep)) {
      await rm(target, { recursive: true, force: true }).catch(() => {})
    }
  }
  iconCache.clear()
  broadcastExtensionsChanged()
  return { ok: true, extensions: await listBrowserExtensions() }
}

function openExtensionChildWindow(
  parent: BrowserWindow,
  extensionId: string,
  relPath: string,
  opts: {
    mode: 'popup' | 'options'
    anchor?: { x: number; y: number }
  }
): boolean {
  const url = extensionPageUrl(extensionId, relPath)
  const ses = getHorizonSession()
  const ext = ses.extensions.getExtension(extensionId)
  if (!url || !ext || parent.isDestroyed()) return false

  if (opts.mode === 'popup') {
    const existing = activePopups.get(extensionId)
    if (existing && !existing.isDestroyed()) {
      existing.close()
      return true
    }
    closeAllExtensionPopups()
  }

  const width = opts.mode === 'popup' ? 390 : 680
  const height = opts.mode === 'popup' ? 540 : 600
  const display = screen.getDisplayMatching(parent.getBounds())
  const wa = display.workArea

  let x = Math.round(wa.x + (wa.width - width) / 2)
  let y = Math.round(wa.y + (wa.height - height) / 2)

  if (opts.mode === 'popup' && opts.anchor) {
    const parentBounds = parent.getBounds()
    const rawX = parentBounds.x + Math.round(opts.anchor.x) - width + 32
    const rawY = parentBounds.y + Math.round(opts.anchor.y) + 8
    x = Math.max(wa.x + 8, Math.min(wa.x + wa.width - width - 8, rawX))
    y = Math.max(wa.y + 8, Math.min(wa.y + wa.height - height - 8, rawY))
  }

  const win = new BrowserWindow({
    parent,
    x,
    y,
    width,
    height,
    minWidth: 280,
    minHeight: 220,
    title: `${ext.name} — Nitorel Surf`,
    autoHideMenuBar: true,
    frame: opts.mode !== 'popup',
    resizable: true,
    alwaysOnTop: opts.mode === 'popup',
    backgroundColor: '#fbf6ec',
    webPreferences: {
      session: ses,
      preload: resolve(__dirname, '../preload/extensionPopup.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false
    }
  })

  const wc = win.webContents
  popupWebContentsIds.add(wc.id)
  if (opts.mode === 'popup') {
    activePopups.set(extensionId, win)
  }

  const isOwnExtensionUrl = (target: string) => {
    try {
      const parsed = new URL(target)
      return parsed.protocol === 'chrome-extension:' && parsed.hostname === extensionId
    } catch {
      return false
    }
  }

  wc.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:\/\//i.test(target)) {
      const mainWin = getMainWindow()
      if (mainWin && !mainWin.isDestroyed()) {
        IPC_EVENTS_MAIN.newWindowRequest.sendToWebContents(mainWin.webContents, {
          url: target,
          disposition: 'foreground-tab',
          source: 'context-menu'
        })
      }
    }
    return { action: 'deny' }
  })

  wc.on('will-attach-webview', (event) => event.preventDefault())
  wc.on('will-navigate', (event, target) => {
    if (isOwnExtensionUrl(target)) return
    event.preventDefault()
    if (/^https?:\/\//i.test(target)) {
      const mainWin = getMainWindow()
      if (mainWin && !mainWin.isDestroyed()) {
        IPC_EVENTS_MAIN.newWindowRequest.sendToWebContents(mainWin.webContents, {
          url: target,
          disposition: 'foreground-tab',
          source: 'context-menu'
        })
      }
    }
  })

  wc.on('before-input-event', (event, input) => {
    if (opts.mode === 'popup' && input.type === 'keyDown' && input.key === 'Escape') {
      event.preventDefault()
      if (!win.isDestroyed()) win.close()
    }
  })

  if (opts.mode === 'popup') {
    win.on('blur', () => {
      if (!win.isDestroyed()) win.close()
    })
  }

  win.on('closed', () => {
    popupWebContentsIds.delete(wc.id)
    if (activePopups.get(extensionId) === win) {
      activePopups.delete(extensionId)
    }
  })

  void win.loadURL(url)
  return true
}

export async function openBrowserExtensionAction(
  parent: BrowserWindow,
  extensionId: string,
  anchor?: { x: number; y: number }
): Promise<boolean> {
  if (!EXTENSION_ID_RE.test(extensionId)) return false
  const ses = getHorizonSession()
  const ext = ses.extensions.getExtension(extensionId)
  if (!ext) return false

  const ui = extractExtensionUiPaths(extensionId, ext.manifest as Record<string, unknown>)
  if (ui.popupPath) {
    return openExtensionChildWindow(parent, extensionId, ui.popupPath, { mode: 'popup', anchor })
  }
  if (ui.optionsPath) {
    return openExtensionChildWindow(parent, extensionId, ui.optionsPath, { mode: 'options' })
  }
  return false
}

export async function openBrowserExtensionOptions(
  parent: BrowserWindow,
  extensionId: string
): Promise<boolean> {
  if (!EXTENSION_ID_RE.test(extensionId)) return false
  const ses = getHorizonSession()
  const ext = ses.extensions.getExtension(extensionId)
  if (!ext) return false
  const ui = extractExtensionUiPaths(extensionId, ext.manifest as Record<string, unknown>)
  if (!ui.optionsPath) return false
  return openExtensionChildWindow(parent, extensionId, ui.optionsPath, { mode: 'options' })
}

export function setupBrowserExtensionPopupBridgeIpc(): void {
  if (popupIpcRegistered) return
  popupIpcRegistered = true

  const isAuthorizedPopupSender = (event: Electron.IpcMainInvokeEvent): boolean => {
    try {
      const sender = event.sender
      if (sender.isDestroyed() || !popupWebContentsIds.has(sender.id)) return false
      return sender.getURL().startsWith('chrome-extension://')
    } catch {
      return false
    }
  }

  ipcMain.handle('ext-popup:active-tab', (event) => {
    if (!isAuthorizedPopupSender(event)) return null
    const active = getActiveViewWebContents()
    return active && !active.isDestroyed() ? active.id : null
  })

  ipcMain.handle(
    'ext-popup:open-tab',
    (event, payload: { url?: unknown; active?: unknown } | undefined) => {
      if (!isAuthorizedPopupSender(event)) return null
      const rawUrl = typeof payload?.url === 'string' ? payload.url.trim() : ''
      if (!/^https?:\/\//i.test(rawUrl)) return null
      const active = payload?.active !== false
      const mainWin = getMainWindow()
      if (!mainWin || mainWin.isDestroyed()) return null
      IPC_EVENTS_MAIN.newWindowRequest.sendToWebContents(mainWin.webContents, {
        url: rawUrl,
        disposition: active ? 'foreground-tab' : 'background-tab',
        source: 'context-menu'
      })
      return { id: -1, url: rawUrl, active }
    }
  )

  ipcMain.handle('ext-popup:close-tab', (event, tabId: unknown) => {
    if (!isAuthorizedPopupSender(event)) return false
    const id = typeof tabId === 'number' && Number.isInteger(tabId) ? tabId : null
    if (!id) return false
    const mainWin = getMainWindow()
    if (!mainWin || mainWin.isDestroyed()) return false
    IPC_EVENTS_MAIN.closeTabWebContentsId.sendToWebContents(mainWin.webContents, id)
    return true
  })

  ipcMain.handle('ext-popup:window-info', (event) => {
    if (!isAuthorizedPopupSender(event)) return null
    const mainWin = getMainWindow()
    const b =
      mainWin && !mainWin.isDestroyed()
        ? mainWin.getBounds()
        : { x: 0, y: 0, width: 1280, height: 800 }
    return {
      id: 1,
      focused: mainWin && !mainWin.isDestroyed() ? mainWin.isFocused() : true,
      top: b.y,
      left: b.x,
      width: b.width,
      height: b.height,
      state:
        mainWin && !mainWin.isDestroyed()
          ? mainWin.isMaximized()
            ? 'maximized'
            : mainWin.isMinimized()
              ? 'minimized'
              : mainWin.isFullScreen()
                ? 'fullscreen'
                : 'normal'
          : 'normal',
      type: 'normal'
    }
  })
}
