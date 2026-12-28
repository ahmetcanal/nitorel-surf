import { session } from 'electron'
import { assertOrdinarySessionPartition } from './workspaceSessionBoundary'
import { isSpellcheckDictionaryDownloadUrl } from './spellcheckPolicy'
import { getWebRequestManager } from './webRequestManager'
import {
  clearAllPermissions,
  clearSessionPermissions,
  getPermissionConfig,
  getUserConfig,
  removePermission
} from './config'

export type ClearBrowsingDataOptions = {
  cache?: boolean
  cookies?: boolean
  siteStorage?: boolean
  permissions?: boolean
}

export type ClearBrowsingDataResult = {
  cleared: string[]
}

export type StoredPermissionItem = {
  sessionId: string
  origin: string
  permission: string
  allowed: boolean
}

const PREFERRED_SPELLCHECK_LANGS = ['tr', 'tr-TR', 'en-US', 'en-GB']
const spellcheckGuardedSessions = new WeakSet<Electron.Session>()

export function blockRemoteSpellcheckDownloads(targetSession: Electron.Session): void {
  if (spellcheckGuardedSessions.has(targetSession)) return
  spellcheckGuardedSessions.add(targetSession)
  getWebRequestManager().addBeforeRequest(targetSession, (details, callback) => {
    if (isSpellcheckDictionaryDownloadUrl(details.url)) {
      callback({ cancel: true })
      return
    }
    callback({})
  })
}

export function applySpellcheckToSession(targetSession: Electron.Session, enabled?: boolean): void {
  blockRemoteSpellcheckDownloads(targetSession)
  const isEnabled = enabled ?? getUserConfig().settings?.spellcheck_enabled !== false
  try {
    targetSession.setSpellCheckerEnabled(isEnabled)
    if (!isEnabled) {
      targetSession.setSpellCheckerLanguages([])
      return
    }
    const available = targetSession.availableSpellCheckerLanguages ?? []
    const chosen: string[] = []
    for (const lang of PREFERRED_SPELLCHECK_LANGS) {
      if (available.includes(lang) && !chosen.includes(lang)) {
        chosen.push(lang)
      }
    }
    // Keep at most one Turkish and one English dictionary so Electron does not reject combos.
    const deduped: string[] = []
    const seenBase = new Set<string>()
    for (const lang of chosen) {
      const base = lang.split('-')[0]
      if (seenBase.has(base)) continue
      seenBase.add(base)
      deduped.push(lang)
    }
    if (deduped.length > 0) {
      targetSession.setSpellCheckerLanguages(deduped)
    }
  } catch {
    // Some headless or minimal environments do not ship hunspell dictionaries.
  }
}

export function listStoredPermissions(): StoredPermissionItem[] {
  const config = getPermissionConfig()
  const items: StoredPermissionItem[] = []
  for (const [sessionId, origins] of Object.entries(config)) {
    if (!origins || typeof origins !== 'object') continue
    for (const [origin, perms] of Object.entries(origins)) {
      if (!perms || typeof perms !== 'object') continue
      for (const [permission, allowed] of Object.entries(perms)) {
        if (typeof allowed !== 'boolean') continue
        items.push({ sessionId, origin, permission, allowed })
      }
    }
  }
  items.sort((a, b) => a.origin.localeCompare(b.origin) || a.permission.localeCompare(b.permission))
  return items
}

export function revokeStoredPermission(
  sessionId: string,
  origin: string,
  permission: string
): StoredPermissionItem[] {
  removePermission(sessionId, origin, permission)
  return listStoredPermissions()
}

export function clearAllStoredPermissions(): StoredPermissionItem[] {
  clearAllPermissions()
  return []
}

export async function clearBrowsingData(
  options: ClearBrowsingDataOptions,
  partition = 'persist:horizon'
): Promise<ClearBrowsingDataResult> {
  assertOrdinarySessionPartition(partition)
  const targetSession = session.fromPartition(partition)
  const cleared: string[] = []

  if (options.cache) {
    await targetSession.clearCache()
    cleared.push('cache')
  }

  const storages: ('cookies' | 'localstorage' | 'indexdb' | 'serviceworkers' | 'cachestorage')[] =
    []
  if (options.cookies) {
    storages.push('cookies')
  }
  if (options.siteStorage) {
    storages.push('localstorage', 'indexdb', 'serviceworkers', 'cachestorage')
  }

  if (storages.length > 0) {
    await targetSession.clearStorageData({ storages })
    if (options.cookies) cleared.push('cookies')
    if (options.siteStorage) cleared.push('siteStorage')
  }

  if (options.permissions) {
    // Generic browsing-data cleanup is scoped to its target session. The
    // separately named clear-all permission action remains explicit/global.
    const storagePath = targetSession.getStoragePath()
    if (storagePath) {
      clearSessionPermissions(storagePath)
      cleared.push('permissions')
    }
  }

  return { cleared }
}

export async function clearSiteDataForOrigin(
  rawOrigin: string,
  partition = 'persist:horizon'
): Promise<{ ok: boolean; origin: string }> {
  assertOrdinarySessionPartition(partition)
  let parsed: URL
  try {
    parsed = new URL(rawOrigin)
  } catch {
    return { ok: false, origin: '' }
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, origin: '' }
  }
  const origin = parsed.origin
  const targetSession = session.fromPartition(partition)
  await targetSession.clearStorageData({
    origin,
    storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers', 'cachestorage']
  })
  const storagePath = targetSession.getStoragePath()
  if (storagePath) {
    const existing = listStoredPermissions().filter(
      (item) => item.sessionId === storagePath && item.origin === origin
    )
    for (const item of existing) {
      removePermission(item.sessionId, item.origin, item.permission)
    }
  }
  return { ok: true, origin }
}
