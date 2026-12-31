// Loaded on demand: requiring these at startup cost ~50 ms on the main process before the
// window could be created, although the blocker is only set up afterwards.
import type { ElectronBlocker } from '@ghostery/adblocker-electron'
import { app, ipcMain, net, session } from 'electron'
import { readFile, rename, stat, writeFile } from 'fs/promises'
import { createRequire } from 'node:module'
import { join, resolve } from 'path'
import { AdblockerSessionController } from './adblockerSessions'
import { Worker } from 'worker_threads'
import { changeMenuItemLabel } from './appMenu'
import { getUserConfig, updateUserConfigSettings } from './config'
import { ipcSenders } from './ipcHandlers'
import { getWebRequestManager } from './webRequestManager'
import { ADBLOCK_RETRY_DELAYS_MS, answerListFetch, isListFetchRequest } from './adblockListFetch'
import {
  addAllowlistHost,
  isAdblockExempt,
  isAllowlistedHost,
  normalizeAllowlistHost,
  removeAllowlistHost,
  sanitizeAllowlistHosts
} from './adblockAllowlist'
import { useLogScope } from '@deta/utils'
import { pickLang } from '@deta/utils/i18n'

const log = useLogScope('Adblocker')

let blocker: ElectronBlocker | null = null
let cachedPreloadPath: string | null | undefined

const EMPTY_ALLOWLIST: string[] = []
let cachedAllowlistSource: unknown = undefined
let cachedAllowlistResult: string[] = EMPTY_ALLOWLIST

function getCachedAllowlistHosts(): string[] {
  const raw = getUserConfig().settings?.adblock_allowlist
  if (raw === cachedAllowlistSource) return cachedAllowlistResult
  cachedAllowlistSource = raw
  const sanitized = sanitizeAllowlistHosts(raw)
  cachedAllowlistResult = sanitized.length > 0 ? sanitized : EMPTY_ALLOWLIST
  return cachedAllowlistResult
}

const sessionController = new AdblockerSessionController(ipcMain)

function getAdblockerPreloadPath(): string | null {
  if (cachedPreloadPath !== undefined) return cachedPreloadPath
  try {
    const requireFromAdblocker = createRequire(require.resolve('@ghostery/adblocker-electron'))
    cachedPreloadPath = resolve(
      requireFromAdblocker.resolve('@ghostery/adblocker-electron-preload')
    )
  } catch (err) {
    log.warn('Could not resolve @ghostery/adblocker-electron-preload:', err)
    cachedPreloadPath = null
  }
  return cachedPreloadPath
}

// Partitions that asked for the blocker before it finished loading.
const pendingPartitions = new Set<string>()

// Renamed when the list set changes, so an older engine is rebuilt instead of reused.
const CACHE_FILE = 'adblocker-engine-full.bin'
const CACHE_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000
// A stale cache is refreshed after startup has settled, not while the window is opening.
const REFRESH_DELAY_MS = 60 * 1000

const cachePath = () => join(app.getPath('userData'), CACHE_FILE)

function configureBlocker(instance: ElectronBlocker) {
  // The DOM mutation observer sends an IPC round trip for every DOM change.
  // Streaming pages (AI chats) change the DOM constantly, which made the whole
  // browser sluggish. Network blocking and first-load cosmetics stay on.
  instance.onIsMutationObserverEnabled = async () => false

  // Cosmetic filters and scriptlets are injected through a preload, outside
  // webRequest, so the allowlist has to be applied here as well.
  const injectCosmetics = instance.onInjectCosmeticFilters
  instance.onInjectCosmeticFilters = async (event, url, msg) => {
    const userAllowlist = getCachedAllowlistHosts()
    let pageUrl: string | undefined
    try {
      pageUrl = event?.sender?.getURL?.() || event?.senderFrame?.top?.url
    } catch {
      pageUrl = undefined
    }
    const frameUrl = event?.senderFrame?.url || url
    if (
      isAdblockExempt(url, pageUrl, userAllowlist) ||
      (frameUrl !== url && isAdblockExempt(frameUrl, pageUrl, userAllowlist))
    ) {
      return
    }
    return injectCosmetics(event, url, msg)
  }
  return instance
}

async function readCachedEngine(): Promise<{ engine: ElectronBlocker; stale: boolean } | null> {
  try {
    const [buffer, info] = await Promise.all([readFile(cachePath()), stat(cachePath())])
    // Throws on a corrupt file or one written by another engine version.
    const { ElectronBlocker } = await import('@ghostery/adblocker-electron')
    const engine = ElectronBlocker.deserialize(new Uint8Array(buffer)) as ElectronBlocker
    return { engine, stale: Date.now() - info.mtimeMs > CACHE_MAX_AGE_MS }
  } catch {
    return null
  }
}

function buildEngineInWorker(): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    // NOTE: the path is relative to how main is configured in electron.vite.config.ts
    const workerPath = app.isPackaged
      ? join(process.resourcesPath, 'app.asar.unpacked', 'out', 'main', 'adblockEngine.js')
      : join(__dirname, 'adblockEngine.js')
    const worker = new Worker(workerPath)
    worker.on('message', (msg: unknown) => {
      // The worker asks for each filter list; Chromium's network stack downloads it.
      if (isListFetchRequest(msg)) {
        void answerListFetch(msg, (url) => net.fetch(url)).then((reply) =>
          worker.postMessage(reply)
        )
        return
      }
      const result = msg as { data?: Uint8Array; error?: string }
      if (result.data) resolve(result.data)
      else reject(new Error(result.error ?? 'adblock worker failed'))
      void worker.terminate()
    })
    worker.once('error', reject)
    worker.once('exit', (code) => {
      if (code !== 0) reject(new Error(`adblock worker exited with code ${code}`))
    })
  })
}

async function refreshCache(): Promise<Uint8Array> {
  const data = await buildEngineInWorker()
  try {
    // Write to a temporary file first so a crash never leaves a half-written cache.
    const tmp = `${cachePath()}.tmp`
    await writeFile(tmp, data)
    await rename(tmp, cachePath())
  } catch (err) {
    log.warn('Could not write the adblocker cache:', err)
  }
  return data
}

async function downloadEngine(): Promise<ElectronBlocker> {
  const data = await refreshCache()
  const { ElectronBlocker } = await import('@ghostery/adblocker-electron')
  return ElectronBlocker.deserialize(data) as ElectronBlocker
}

/*
 * Used to download and parse the filter lists on every launch, and the main window was
 * only created after that finished: startup waited on the network (much longer on a slow
 * or offline connection). The parsed engine is now cached on disk and loaded in the
 * background; the window opens right away. A stale cache is still used for this session
 * and refreshed in the background for the next launch.
 */
export async function setupAdblocker() {
  try {
    const cached = await readCachedEngine()
    if (cached) {
      activateBlocker(cached.engine)
      if (cached.stale) {
        setTimeout(() => {
          refreshCache().catch((err) => log.warn('Adblocker list refresh failed:', err))
        }, REFRESH_DELAY_MS).unref()
      }
      return
    }

    activateBlocker(await downloadEngine())
  } catch (err) {
    log.error('Failed to set up the adblocker:', err)
    scheduleFirstBuildRetry(0)
  }
}

/*
 * With no cached engine, a failed first download used to leave the session without any
 * blocking until the next launch. Try again on a backoff; the first success activates it.
 */
function scheduleFirstBuildRetry(attempt: number) {
  const delay = ADBLOCK_RETRY_DELAYS_MS[attempt]
  if (delay === undefined || blocker) return
  setTimeout(() => {
    if (blocker) return
    downloadEngine()
      .then((engine) => {
        if (!blocker) activateBlocker(engine)
      })
      .catch((err) => {
        log.warn(`Adblocker list download retry ${attempt + 1} failed:`, err)
        scheduleFirstBuildRetry(attempt + 1)
      })
  }, delay).unref()
}

function activateBlocker(instance: ElectronBlocker) {
  blocker = configureBlocker(instance)
  const partitions = [...pendingPartitions]
  pendingPartitions.clear()
  partitions.forEach((partition) => initAdblocker(partition))
}

export function initAdblocker(partition: string) {
  if (!blocker) {
    pendingPartitions.add(partition)
    return
  }

  // Get initial state
  const config = getUserConfig()
  const isEnabled = config.settings.adblockerEnabled ?? false

  setAdblockerState(partition, isEnabled)
}

export function setAdblockerState(
  partition: string,
  state: boolean,
  options: { persist?: boolean } = {}
): void {
  const persist = options.persist ?? partition === 'persist:horizon'

  if (!blocker) {
    // Still loading: store the choice, initAdblocker applies it once the engine is ready.
    pendingPartitions.add(partition)
    if (persist) {
      updateUserConfigSettings({ adblockerEnabled: state })
      ipcSenders.adBlockChanged(partition, state)
      changeMenuItemLabel(
        'adblocker',
        state
          ? pickLang('Reklam Engelleyiciyi Kapat', 'Disable Adblocker')
          : pickLang('Reklam Engelleyiciyi Aç', 'Enable Adblocker')
      )
    }
    return
  }

  const webRequestManager = getWebRequestManager()
  const targetSession = session.fromPartition(partition)

  if (state) {
    if (!sessionController.isEnabled(partition)) {
      const active = blocker
      const exempt = (
        details: Electron.OnBeforeRequestListenerDetails | Electron.OnHeadersReceivedListenerDetails
      ) => {
        let pageUrl: string | undefined
        try {
          pageUrl = details.webContents?.getURL()
        } catch {
          pageUrl = undefined
        }
        const userAllowlist = getCachedAllowlistHosts()
        return isAdblockExempt(details.url, pageUrl, userAllowlist)
      }
      sessionController.enable(
        partition,
        targetSession,
        () => ({
          removeBeforeRequest: webRequestManager.addBeforeRequest(
            targetSession,
            (details, callback) =>
              exempt(details) ? callback({}) : active.onBeforeRequest(details, callback)
          ),
          removeHeadersReceived: webRequestManager.addHeadersReceived(
            targetSession,
            (details, callback) =>
              exempt(details) ? callback({}) : active.onHeadersReceived(details, callback)
          )
        }),
        {
          loadCosmeticFilters: active.config.loadCosmeticFilters === true,
          preloadPath: getAdblockerPreloadPath(),
          onInjectCosmeticFilters: (event, url, msg) =>
            active.onInjectCosmeticFilters(event, url, msg),
          onIsMutationObserverEnabled: (event) => active.onIsMutationObserverEnabled(event)
        }
      )
    }
  } else {
    sessionController.disable(partition)
  }

  if (persist) {
    // Store state
    updateUserConfigSettings({ adblockerEnabled: state })

    // Notify renderer
    ipcSenders.adBlockChanged(partition, state)

    // Modify menu item status
    changeMenuItemLabel(
      'adblocker',
      state
        ? pickLang('Reklam Engelleyiciyi Kapat', 'Disable Adblocker')
        : pickLang('Reklam Engelleyiciyi Aç', 'Enable Adblocker')
    )
  }
}

export function detachAdblockerFromPartition(partition: string): void {
  pendingPartitions.delete(partition)
  sessionController.disable(partition)
}

export function getAdblockUserAllowlist(): string[] {
  return sanitizeAllowlistHosts(getUserConfig().settings?.adblock_allowlist)
}

export function setAdblockSiteExempt(
  rawHost: string,
  exempt: boolean
): {
  allowlist: string[]
  host: string | null
  exempt: boolean
} {
  const host = normalizeAllowlistHost(rawHost)
  const current = getAdblockUserAllowlist()
  if (!host) {
    return { allowlist: current, host: null, exempt: false }
  }
  const next = exempt ? addAllowlistHost(current, host) : removeAllowlistHost(current, host)
  const updated = updateUserConfigSettings({ adblock_allowlist: next })
  ipcSenders.userConfigSettingsChange(updated)
  return {
    allowlist: next,
    host,
    exempt: isAllowlistedHost(host, next)
  }
}

export function getAdblockerState(partition: string): boolean {
  // While the engine loads, report the stored choice so the UI does not flip to "off".
  if (!blocker) return getUserConfig().settings.adblockerEnabled ?? false
  const isEnabled = sessionController.isEnabled(partition)

  const config = getUserConfig()
  const stored = config.settings.adblockerEnabled ?? false

  if (partition === 'persist:horizon' && stored !== isEnabled) {
    setAdblockerState(partition, isEnabled)
  }

  return isEnabled
}

export function toggleAdblocker(partition: string): boolean {
  const isEnabled = getAdblockerState(partition)
  const newState = !isEnabled

  setAdblockerState(partition, newState)

  return newState
}

export function getAdblocker(): ElectronBlocker | null {
  return blocker
}
