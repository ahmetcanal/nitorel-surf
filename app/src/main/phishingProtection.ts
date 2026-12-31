import { app, BrowserWindow, dialog, net, type WebContents } from 'electron'
import { readFile, rename, stat, writeFile } from 'fs/promises'
import { join } from 'path'
import { useLogScope } from '@deta/utils'
import { pickLang } from '@deta/utils/i18n'
import { getUserConfig } from './config'
import { lookupHost as lookupIn, parseDomainList, type ThreatKind } from './threatLists'

const log = useLogScope('PhishingProtection')

/*
 * Known phishing and malware hosts, from malware-filter (https://gitlab.com/malware-filter):
 * phishing-filter (OpenPhish, PhishTank, PhishStats) and urlhaus-filter (abuse.ch URLhaus,
 * online entries). Only the lists are downloaded, once a day; the pages you visit are checked
 * on this computer and never sent anywhere.
 */
const LISTS = [
  {
    kind: 'phishing' as const,
    urls: [
      'https://malware-filter.gitlab.io/malware-filter/phishing-filter-domains.txt',
      'https://malware-filter.pages.dev/phishing-filter-domains.txt',
      'https://curbengh.github.io/phishing-filter/phishing-filter-domains.txt'
    ]
  },
  {
    kind: 'malware' as const,
    urls: [
      'https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-domains-online.txt',
      'https://malware-filter.pages.dev/urlhaus-filter-domains-online.txt',
      'https://curbengh.github.io/urlhaus-filter/urlhaus-filter-domains-online.txt'
    ]
  }
]

const CACHE_FILE = 'phishing-protection.json'
const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000
const MAX_LIST_BYTES = 20 * 1024 * 1024

const flagged = new Map<string, ThreatKind>()
/** Hosts the user chose to open anyway, for this session. */
const bypassed = new Set<string>()
let refreshTimer: NodeJS.Timeout | null = null

const cachePath = () => join(app.getPath('userData'), CACHE_FILE)

export function isPhishingProtectionEnabled(): boolean {
  return getUserConfig().settings?.phishing_protection !== false
}

function load(lists: { kind: ThreatKind; hosts: string[] }[]): void {
  flagged.clear()
  // Phishing goes last so it wins where a host is in both lists.
  const ordered = [
    ...lists.filter((l) => l.kind !== 'phishing'),
    ...lists.filter((l) => l.kind === 'phishing')
  ]
  for (const list of ordered) {
    for (const host of list.hosts) flagged.set(host, list.kind)
  }
  log.debug(`loaded ${flagged.size} flagged hosts`)
}

async function fetchList(urls: string[]): Promise<string[]> {
  for (const url of urls) {
    try {
      const response = await net.fetch(url, { cache: 'no-store' })
      if (!response.ok) continue
      const text = await response.text()
      if (text.length > MAX_LIST_BYTES) continue
      const hosts = parseDomainList(text)
      if (hosts.length > 0) return hosts
    } catch (error) {
      log.warn(`could not download ${url}:`, error)
    }
  }
  throw new Error('every mirror failed')
}

async function refresh(): Promise<void> {
  const lists = await Promise.all(
    LISTS.map(async (list) => ({ kind: list.kind, hosts: await fetchList(list.urls) }))
  )
  load(lists)
  try {
    const tmp = `${cachePath()}.tmp`
    await writeFile(tmp, JSON.stringify({ lists }))
    await rename(tmp, cachePath())
  } catch (error) {
    log.warn('could not write the list cache:', error)
  }
}

/** Loads the cached lists right away and refreshes them in the background once a day. */
export async function setupPhishingProtection(): Promise<void> {
  let stale = true
  try {
    const [text, info] = await Promise.all([readFile(cachePath(), 'utf8'), stat(cachePath())])
    const cached = JSON.parse(text) as { lists?: { kind: ThreatKind; hosts: string[] }[] }
    if (Array.isArray(cached.lists)) load(cached.lists)
    stale = Date.now() - info.mtimeMs > CACHE_MAX_AGE_MS
  } catch {
    // No cache yet.
  }
  const run = () => {
    if (!isPhishingProtectionEnabled()) return
    refresh().catch((error) => log.warn('list refresh failed:', error))
  }
  if (stale) setTimeout(run, flagged.size ? 30_000 : 2_000).unref()
  if (!refreshTimer) refreshTimer = setInterval(run, CACHE_MAX_AGE_MS).unref()
}

function threatFor(url: string): { host: string; kind: ThreatKind } | null {
  if (!isPhishingProtectionEnabled() || flagged.size === 0) return null
  let host: string
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    host = parsed.hostname.toLowerCase()
  } catch {
    return null
  }
  if (bypassed.has(host)) return null
  const kind = lookupIn(host, flagged)
  return kind ? { host, kind } : null
}

function ownerWindow(contents: WebContents | undefined): BrowserWindow | undefined {
  const host = contents?.hostWebContents ?? contents
  return (
    (host && BrowserWindow.fromWebContents(host)) || BrowserWindow.getFocusedWindow() || undefined
  )
}

async function confirmOpen(
  contents: WebContents | undefined,
  host: string,
  kind: ThreatKind,
  what: 'page' | 'download'
): Promise<boolean> {
  const title =
    kind === 'phishing'
      ? pickLang('Sahte site uyarısı', 'Phishing site warning')
      : pickLang('Zararlı yazılım uyarısı', 'Malware warning')
  const message =
    kind === 'phishing'
      ? pickLang(
          `${host} kimlik avı (sahte giriş) sitesi olarak bildirildi.`,
          `${host} has been reported as a phishing (fake sign-in) site.`
        )
      : pickLang(
          `${host} zararlı yazılım dağıtan bir adres olarak bildirildi.`,
          `${host} has been reported for distributing malware.`
        )
  const detail =
    (what === 'download'
      ? pickLang('Bu indirme durduruldu. ', 'This download was stopped. ')
      : pickLang(
          'Bu sayfa şifreni, kart bilgini veya kişisel verilerini çalmaya çalışabilir. ',
          'This page may try to steal your password, card details, or personal data. '
        )) +
    pickLang(
      'Kaynak: malware-filter listeleri. Yanlış olduğunu düşünüyorsan yine de devam edebilirsin.',
      'Source: malware-filter lists. If you believe this is a mistake, you can still continue.'
    )
  const options = {
    type: 'warning' as const,
    title,
    message,
    detail,
    buttons: [
      pickLang('Güvenli tarafta kal', 'Stay safe'),
      what === 'download'
        ? pickLang('Yine de indir', 'Download anyway')
        : pickLang('Yine de aç', 'Open anyway')
    ],
    defaultId: 0,
    cancelId: 0,
    noLink: true
  }
  const window = ownerWindow(contents)
  const { response } = window
    ? await dialog.showMessageBox(window, options)
    : await dialog.showMessageBox(options)
  return response === 1
}

/**
 * A main-frame request: false lets it through. For a listed host it cancels the request
 * (answers true) and asks; when the user opens it anyway, the host is let through for this
 * session and the page is loaded again.
 */
export function interceptFlaggedNavigation(details: {
  url: string
  resourceType?: string
  webContents?: WebContents
}): boolean {
  if (details.resourceType !== 'mainFrame') return false
  const threat = threatFor(details.url)
  if (!threat) return false
  const contents = details.webContents
  void confirmOpen(contents, threat.host, threat.kind, 'page').then((open) => {
    if (!open || !contents || contents.isDestroyed()) return
    bypassed.add(threat.host)
    void contents.loadURL(details.url)
  })
  return true
}

/**
 * A download from a listed host: cancelled before any byte is written, then the user may
 * download it anyway. True when the download was stopped.
 */
export function interceptFlaggedDownload(
  item: Electron.DownloadItem,
  source: WebContents | undefined
): boolean {
  const url = item.getURL()
  const threat = threatFor(url) ?? threatFor(item.getURLChain?.()[0] ?? '')
  if (!threat) return false
  item.cancel()
  void confirmOpen(source, threat.host, threat.kind, 'download').then((proceed) => {
    if (!proceed || !source || source.isDestroyed()) return
    bypassed.add(threat.host)
    source.downloadURL(url)
  })
  return true
}
