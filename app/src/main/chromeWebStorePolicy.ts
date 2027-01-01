import { pickLang } from '../shared/lang.mjs'

export const BROWSER_EXTENSIONS_FILE = 'nitorel-browser-extensions.json'
export const BROWSER_EXTENSIONS_DIR = 'nitorel-extensions'
export const MAX_BROWSER_EXTENSIONS = 30
export const MAX_CRX_DOWNLOAD_BYTES = 50 * 1024 * 1024
export const MAX_CRX_UNPACKED_BYTES = 80 * 1024 * 1024
export const MAX_CRX_FILES = 2500
export const COMPAT_CHROME_PROD_VERSION = '9999.0.9999.0'
export const EXTENSION_COMPAT_SHIM_FILE = 'nitorel-compat-shim.js'
export const EXTENSION_SW_SHIM_BASENAME = 'nitorel-sw-shim.js'

export const EXTENSION_ID_RE = /^[a-p]{32}$/

/**
 * Self-contained compatibility shim injected into third-party Chrome extensions loaded in
 * Electron 45:
 * - Maps `chrome.storage.sync` to `chrome.storage.local` because Electron throws
 *   `"sync" is not available in this instance of Chrome` on sync storage calls, which
 *   breaks settings initialization in popular extensions (Hover Zoom+, Dark Reader, etc.).
 * - Provides safe fallbacks for `chrome.storage.session`, `chrome.action`, `chrome.permissions`,
 *   `chrome.contextMenus`, and `chrome.notifications` only when absent in Electron.
 */
export const EXTENSION_COMPAT_SHIM_SOURCE = `(() => {
  const g = typeof globalThis !== 'undefined' ? globalThis : self;
  if (g.__nitorelExtCompatShimmed) return;
  g.__nitorelExtCompatShimmed = true;
  const c = g.chrome;
  if (!c) return;

  const makeEvent = () => {
    const listeners = new Set();
    return {
      addListener: (fn) => { if (typeof fn === 'function') listeners.add(fn); },
      removeListener: (fn) => { listeners.delete(fn); },
      hasListener: (fn) => listeners.has(fn),
      hasListeners: () => listeners.size > 0
    };
  };

  if (c.storage && c.storage.local) {
    const local = c.storage.local;
    const syncProxy = {
      QUOTA_BYTES: 102400,
      QUOTA_BYTES_PER_ITEM: 8192,
      MAX_ITEMS: 512,
      MAX_WRITE_OPERATIONS_PER_HOUR: 1800,
      MAX_WRITE_OPERATIONS_PER_MINUTE: 120,
      get: (...args) => local.get(...args),
      set: (...args) => local.set(...args),
      remove: (...args) => local.remove(...args),
      clear: (...args) => local.clear(...args),
      getBytesInUse: (...args) =>
        typeof local.getBytesInUse === 'function' ? local.getBytesInUse(...args) : Promise.resolve(0),
      setAccessLevel: (...args) =>
        typeof local.setAccessLevel === 'function' ? local.setAccessLevel(...args) : Promise.resolve(),
      onChanged: local.onChanged || makeEvent()
    };
    try {
      Object.defineProperty(c.storage, 'sync', {
        value: syncProxy,
        configurable: true,
        enumerable: true
      });
    } catch {
      try {
        c.storage.sync = syncProxy;
      } catch {}
    }

    if (!c.storage.session) {
      const mem = new Map();
      const memArea = {
        get: (keys, cb) => {
          const out = {};
          if (keys == null) {
            for (const [k, v] of mem.entries()) out[k] = v;
          } else if (typeof keys === 'string') {
            if (mem.has(keys)) out[keys] = mem.get(keys);
          } else if (Array.isArray(keys)) {
            for (const k of keys) if (mem.has(k)) out[k] = mem.get(k);
          } else if (typeof keys === 'object') {
            for (const [k, def] of Object.entries(keys)) out[k] = mem.has(k) ? mem.get(k) : def;
          }
          if (typeof cb === 'function') { cb(out); return; }
          return Promise.resolve(out);
        },
        set: (items, cb) => {
          if (items && typeof items === 'object') {
            for (const [k, v] of Object.entries(items)) mem.set(k, v);
          }
          if (typeof cb === 'function') { cb(); return; }
          return Promise.resolve();
        },
        remove: (keys, cb) => {
          const arr = Array.isArray(keys) ? keys : [keys];
          for (const k of arr) mem.delete(k);
          if (typeof cb === 'function') { cb(); return; }
          return Promise.resolve();
        },
        clear: (cb) => {
          mem.clear();
          if (typeof cb === 'function') { cb(); return; }
          return Promise.resolve();
        },
        onChanged: makeEvent()
      };
      try {
        Object.defineProperty(c.storage, 'session', {
          value: memArea,
          configurable: true,
          enumerable: true
        });
      } catch {}
    }
  }

  const noopAsync = (...args) => {
    const cb = args.find((a) => typeof a === 'function');
    if (cb) { cb(); return; }
    return Promise.resolve();
  };

  if (!c.action) {
    c.action = {
      setIcon: noopAsync,
      setBadgeText: noopAsync,
      setBadgeBackgroundColor: noopAsync,
      setBadgeTextColor: noopAsync,
      setTitle: noopAsync,
      setPopup: noopAsync,
      enable: noopAsync,
      disable: noopAsync,
      onClicked: makeEvent()
    };
  }

  if (!c.permissions) {
    c.permissions = {
      contains: (_p, cb) => {
        if (typeof cb === 'function') { cb(false); return; }
        return Promise.resolve(false);
      },
      request: (_p, cb) => {
        if (typeof cb === 'function') { cb(false); return; }
        return Promise.resolve(false);
      },
      getAll: (cb) => {
        const res = { permissions: [], origins: [] };
        if (typeof cb === 'function') { cb(res); return; }
        return Promise.resolve(res);
      },
      remove: (_p, cb) => {
        if (typeof cb === 'function') { cb(true); return; }
        return Promise.resolve(true);
      },
      onAdded: makeEvent(),
      onRemoved: makeEvent()
    };
  }

  if (!c.contextMenus) {
    c.contextMenus = {
      create: (_props, cb) => { if (typeof cb === 'function') cb(); return 'nitorel-ctx'; },
      update: noopAsync,
      remove: noopAsync,
      removeAll: noopAsync,
      onClicked: makeEvent()
    };
  }

  if (!c.notifications) {
    c.notifications = {
      create: (_id, _opts, cb) => {
        const fn = typeof _opts === 'function' ? _opts : cb;
        if (typeof fn === 'function') fn('nitorel-notif');
        return Promise.resolve('nitorel-notif');
      },
      clear: noopAsync,
      onClicked: makeEvent(),
      onClosed: makeEvent()
    };
  }
})();
`

/**
 * Builds an MV3 service worker wrapper placed in the same directory as the original
 * service worker so relative `importScripts(...)` calls keep resolving cleanly.
 * Returns null if the path is invalid or already points to our wrapper.
 */
export function buildExtensionServiceWorkerShim(
  originalSwRelPath: string,
  isModule = false
): { shimRelPath: string; content: string } | null {
  const clean = originalSwRelPath.replace(/\\/g, '/').replace(/^\/+/, '').trim()
  if (!clean || clean.includes('\0')) return null
  const segments = clean.split('/').filter(Boolean)
  if (segments.length === 0 || segments.some((s) => s === '.' || s === '..')) return null
  const base = segments[segments.length - 1]
  if (base === EXTENSION_SW_SHIM_BASENAME) return null
  const dir = segments.slice(0, -1).join('/')
  const shimRelPath = dir ? `${dir}/${EXTENSION_SW_SHIM_BASENAME}` : EXTENSION_SW_SHIM_BASENAME
  const content = isModule
    ? `import '/${EXTENSION_COMPAT_SHIM_FILE}';\nimport ${JSON.stringify('./' + base)};\n`
    : `importScripts('/${EXTENSION_COMPAT_SHIM_FILE}');\nimportScripts(${JSON.stringify('./' + base)});\n`
  return { shimRelPath, content }
}

/**
 * Third-party Chrome extensions loaded into normal browsing MUST NEVER inject into
 * Nitorel account/PKM surfaces or Nitorel Surf's own domains.
 */
export const NITOREL_PROTECTED_EXCLUDE_MATCHES = [
  '*://*.nitorel.com/*',
  '*://nitorel.com/*',
  '*://*.nitorel.surf/*',
  '*://nitorel.surf/*'
] as const

export interface PersistedBrowserExtension {
  id: string
  path: string
  name: string
  version: string
  manifestVersion: 2 | 3
  permissions: string[]
  enabled: boolean
  pinned: boolean
  source: 'webstore' | 'crx' | 'unpacked'
  sourceUrl?: string
  installedAt: string
}

export interface BrowserExtensionsRegistry {
  version: 1
  extensions: PersistedBrowserExtension[]
}

export interface BrowserExtensionSummary extends PersistedBrowserExtension {
  loaded: boolean
  popupPath: string | null
  optionsPath: string | null
  iconDataUrl: string | null
}

/**
 * Extracts a 32-char Chrome Extension ID ([a-p]{32}) from:
 * - https://chromewebstore.google.com/detail/<name>/<id>
 * - https://chromewebstore.google.com/detail/<id>
 * - https://chrome.google.com/webstore/detail/<name>/<id>
 * - A raw 32-char extension ID
 */
export function extractChromeWebStoreExtensionId(rawInput: unknown): string | null {
  if (typeof rawInput !== 'string') return null
  const trimmed = rawInput.trim()
  if (!trimmed) return null
  const lower = trimmed.toLowerCase()
  if (EXTENSION_ID_RE.test(lower)) return lower

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:') return null
  const host = parsed.hostname.toLowerCase()
  const isStoreHost = host === 'chromewebstore.google.com' || host === 'chrome.google.com'
  if (!isStoreHost) return null

  const segments = parsed.pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean)

  if (host === 'chrome.google.com' && segments[0] !== 'webstore') return null
  const detailIdx = segments.indexOf('detail')
  if (detailIdx === -1) return null

  for (let i = segments.length - 1; i > detailIdx; i--) {
    if (EXTENSION_ID_RE.test(segments[i])) {
      return segments[i]
    }
  }
  return null
}

export function buildChromeWebStoreCrxUrl(
  extensionId: string,
  chromiumVersion = '156.0.8078.159'
): string {
  if (!EXTENSION_ID_RE.test(extensionId)) {
    throw new Error(pickLang('Geçersiz Chrome eklenti kimliği.', 'Invalid Chrome extension ID.'))
  }
  const safeVer = /^\d+\.\d+\.\d+\.\d+$/.test(chromiumVersion) ? chromiumVersion : '156.0.8078.159'
  return `https://clients2.google.com/service/update2/crx?response=redirect&prodversion=${encodeURIComponent(safeVer)}&acceptformat=crx3&x=id%3D${extensionId}%26uc`
}

export function isNitorelProtectedHostPattern(pattern: string): boolean {
  const match = pattern
    .trim()
    .toLowerCase()
    .match(/^[a-z*]+:\/\/([^/]+)/)
  if (!match) return false
  const rawHost = match[1].split(':')[0]
  const host = rawHost.startsWith('*.') ? rawHost.slice(2) : rawHost
  return (
    host === 'nitorel.com' ||
    host.endsWith('.nitorel.com') ||
    host === 'nitorel.surf' ||
    host.endsWith('.nitorel.surf')
  )
}

export interface HardenExtensionManifestOptions {
  currentChromeVersion?: string
  crxPublicKeyBase64?: string
  injectCompatShim?: boolean
  serviceWorkerShimPath?: string | null
}

function parseVersionTuple(raw: unknown): number[] | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!/^\d+(?:\.\d+){0,3}$/.test(trimmed)) return null
  return trimmed.split('.').map((part) => Number.parseInt(part, 10))
}

/**
 * Returns true when an extension's `minimum_chrome_version` is strictly newer
 * than the currently running Electron Chromium version.
 */
export function isMinimumChromeVersionExceeding(
  minVersion: unknown,
  currentChromeVersion: string
): boolean {
  const minParts = parseVersionTuple(minVersion)
  const curParts = parseVersionTuple(currentChromeVersion)
  if (!minParts || !curParts) return false
  const len = Math.max(minParts.length, curParts.length)
  for (let i = 0; i < len; i++) {
    const a = minParts[i] ?? 0
    const b = curParts[i] ?? 0
    if (a > b) return true
    if (a < b) return false
  }
  return false
}

/**
 * Hardens a third-party extension's manifest before loading into normal browsing:
 * - Always injects Nitorel protected `exclude_matches` into every `content_scripts` entry.
 * - Strips any explicit `nitorel.com` / `nitorel.surf` host permission entries.
 * - Optionally embeds the verified CRX3 SPKI public key as `manifest.key` so Chromium assigns
 *   the canonical Chrome Web Store extension ID instead of a path-derived unpacked ID.
 * - Optionally strips `minimum_chrome_version` when it exceeds Electron's bundled Chromium
 *   so compatible store extensions can still load in compatibility mode.
 * - Does not mutate the input object.
 */
export function hardenExtensionManifestForSurf<T extends Record<string, unknown>>(
  manifest: T,
  options?: HardenExtensionManifestOptions
): T {
  const clone = JSON.parse(JSON.stringify(manifest)) as Record<string, unknown>

  if (Array.isArray(clone.content_scripts)) {
    clone.content_scripts = clone.content_scripts.map((entry) => {
      if (!entry || typeof entry !== 'object') return entry
      const rec = { ...(entry as Record<string, unknown>) }
      const existing = Array.isArray(rec.exclude_matches)
        ? rec.exclude_matches.filter((m): m is string => typeof m === 'string')
        : []
      rec.exclude_matches = [...new Set([...existing, ...NITOREL_PROTECTED_EXCLUDE_MATCHES])]
      if (
        options?.injectCompatShim &&
        rec.world !== 'MAIN' &&
        Array.isArray(rec.js) &&
        rec.js.length > 0
      ) {
        const jsList = rec.js.filter((s): s is string => typeof s === 'string')
        if (!jsList.includes(EXTENSION_COMPAT_SHIM_FILE)) {
          rec.js = [EXTENSION_COMPAT_SHIM_FILE, ...jsList]
        }
      }
      return rec
    })
  }

  if (
    clone.background &&
    typeof clone.background === 'object' &&
    !Array.isArray(clone.background)
  ) {
    const bg = { ...(clone.background as Record<string, unknown>) }
    if (options?.serviceWorkerShimPath && typeof bg.service_worker === 'string') {
      bg.service_worker = options.serviceWorkerShimPath
    }
    if (options?.injectCompatShim && Array.isArray(bg.scripts) && bg.scripts.length > 0) {
      const scripts = bg.scripts.filter((s): s is string => typeof s === 'string')
      if (!scripts.includes(EXTENSION_COMPAT_SHIM_FILE)) {
        bg.scripts = [EXTENSION_COMPAT_SHIM_FILE, ...scripts]
      }
    }
    clone.background = bg
  }

  if (Array.isArray(clone.host_permissions)) {
    clone.host_permissions = clone.host_permissions.filter(
      (p) => typeof p !== 'string' || !isNitorelProtectedHostPattern(p)
    )
  }

  if (Array.isArray(clone.permissions)) {
    clone.permissions = clone.permissions.filter(
      (p) => typeof p !== 'string' || !isNitorelProtectedHostPattern(p)
    )
  }

  if (
    options?.currentChromeVersion &&
    isMinimumChromeVersionExceeding(clone.minimum_chrome_version, options.currentChromeVersion)
  ) {
    delete clone.minimum_chrome_version
  }

  if (
    options?.crxPublicKeyBase64 &&
    typeof clone.key !== 'string' &&
    options.crxPublicKeyBase64.trim().length > 0
  ) {
    clone.key = options.crxPublicKeyBase64.trim()
  }

  return clone as T
}

export function createEmptyBrowserExtensionsRegistry(): BrowserExtensionsRegistry {
  return { version: 1, extensions: [] }
}

export function normalizeBrowserExtensionsRegistry(raw: unknown): BrowserExtensionsRegistry {
  const empty = createEmptyBrowserExtensionsRegistry()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return empty
  const input = raw as { extensions?: unknown }
  if (!Array.isArray(input.extensions)) return empty

  const seenIds = new Set<string>()
  const cleaned: PersistedBrowserExtension[] = []
  for (const item of input.extensions) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const rec = item as Record<string, unknown>
    if (
      typeof rec.id !== 'string' ||
      !EXTENSION_ID_RE.test(rec.id) ||
      typeof rec.path !== 'string' ||
      !rec.path.trim() ||
      typeof rec.name !== 'string' ||
      !rec.name.trim() ||
      typeof rec.version !== 'string' ||
      !rec.version.trim() ||
      (rec.manifestVersion !== 2 && rec.manifestVersion !== 3)
    ) {
      continue
    }
    if (seenIds.has(rec.id)) continue
    seenIds.add(rec.id)
    const source =
      rec.source === 'webstore' || rec.source === 'crx' || rec.source === 'unpacked'
        ? rec.source
        : 'unpacked'
    const permissions = Array.isArray(rec.permissions)
      ? [...new Set(rec.permissions.filter((p): p is string => typeof p === 'string'))].sort()
      : []
    cleaned.push({
      id: rec.id,
      path: rec.path.trim(),
      name: rec.name.trim().slice(0, 120),
      version: rec.version.trim().slice(0, 40),
      manifestVersion: rec.manifestVersion,
      permissions,
      enabled: rec.enabled !== false,
      pinned: rec.pinned !== false,
      source,
      ...(typeof rec.sourceUrl === 'string' && /^https:\/\//i.test(rec.sourceUrl)
        ? { sourceUrl: rec.sourceUrl.slice(0, 512) }
        : {}),
      installedAt:
        typeof rec.installedAt === 'string' && rec.installedAt.trim()
          ? rec.installedAt
          : new Date(0).toISOString()
    })
    if (cleaned.length >= MAX_BROWSER_EXTENSIONS) break
  }

  return { version: 1, extensions: cleaned }
}

export function upsertBrowserExtension(
  registry: BrowserExtensionsRegistry,
  entry: PersistedBrowserExtension
): BrowserExtensionsRegistry {
  const existing = registry.extensions.filter((e) => e.id !== entry.id)
  if (existing.length >= MAX_BROWSER_EXTENSIONS) {
    throw new Error(
      pickLang(
        `En çok ${MAX_BROWSER_EXTENSIONS} Chrome eklentisi kurulabilir.`,
        `At most ${MAX_BROWSER_EXTENSIONS} Chrome extensions can be installed.`
      )
    )
  }
  return { version: 1, extensions: [...existing, entry] }
}

export function removeBrowserExtensionEntry(
  registry: BrowserExtensionsRegistry,
  extensionId: string
): BrowserExtensionsRegistry {
  return {
    version: 1,
    extensions: registry.extensions.filter((e) => e.id !== extensionId)
  }
}

export function updateBrowserExtensionFlags(
  registry: BrowserExtensionsRegistry,
  extensionId: string,
  patch: Partial<Pick<PersistedBrowserExtension, 'enabled' | 'pinned'>>
): BrowserExtensionsRegistry {
  return {
    version: 1,
    extensions: registry.extensions.map((e) => (e.id === extensionId ? { ...e, ...patch } : e))
  }
}
