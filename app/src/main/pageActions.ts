import { app, dialog, shell } from 'electron'
import { existsSync } from 'node:fs'
import fs from 'node:fs/promises'
import { join } from 'node:path'
import { IPC_EVENTS_MAIN } from '@deta/services/ipc'
import { useLogScope } from '@deta/utils'
import { pickLang } from '@deta/utils/i18n'
import { getActiveViewWebContents, getMainWindow } from './mainWindow'

const log = useLogScope('PageActions')

/** The active tab's address, only when it is an ordinary web page. */
function activeWebPage(): { url: string; title: string } | null {
  const contents = getActiveViewWebContents()
  if (!contents) return null
  const url = contents.getURL()
  if (!/^https?:\/\//i.test(url)) return null
  return { url, title: contents.getTitle() || new URL(url).hostname }
}

function warnNoPage(): void {
  const window = getMainWindow()
  const options = {
    type: 'info' as const,
    message: pickLang(
      'Bu işlem yalnızca bir web sayfasında çalışır.',
      'This action only works on a web page.'
    ),
    detail: pickLang('Bir sitenin sekmesini açıp tekrar dene.', 'Open a website tab and try again.')
  }
  if (window && !window.isDestroyed()) void dialog.showMessageBox(window, options)
  else void dialog.showMessageBox(options)
}

/** Two-letter language for the translation target: the system's, Turkish when unknown. */
function targetLanguage(): string {
  const locale = (app.getLocale() || 'tr').toLowerCase()
  return /^[a-z]{2}/.exec(locale)?.[0] ?? 'tr'
}

/** Google Translate's page proxy for a URL; the whole page is translated, links keep working. */
export function translatedPageUrl(url: string, target: string): string {
  const params = new URLSearchParams({ sl: 'auto', tl: target, hl: target, u: url })
  return `https://translate.google.com/translate?${params.toString()}`
}

/** Opens the active page, translated into the system language, in a new tab. */
export function translateActivePage(): void {
  const page = activeWebPage()
  if (!page) return warnNoPage()
  const window = getMainWindow()
  if (!window || window.isDestroyed()) return
  IPC_EVENTS_MAIN.newWindowRequest.sendToWebContents(window.webContents, {
    url: translatedPageUrl(page.url, targetLanguage()),
    disposition: 'foreground-tab',
    webContentsId: window.webContents.id,
    source: 'app-menu'
  })
}

/** A file name without characters Windows or Linux refuse, kept short. */
export function shortcutFileName(title: string): string {
  const clean = title
    .split('')
    .map((ch) => (ch.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(ch) ? ' ' : ch))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
    .replace(/[. ]+$/, '')
  return clean || 'Nitorel Surf'
}

/** Escapes a value for a .desktop file's Exec line (the spec's quoting, then %% for %). */
export function desktopExecArg(value: string): string {
  const quoted = '"' + value.replace(/(["`$\\])/g, '\\$1') + '"'
  return quoted.replace(/%/g, '%%')
}

/** Percent-encodes the characters the Exec line would otherwise need to escape twice. */
export function encodeUnsafeUrlChars(url: string): string {
  return url.replace(
    /["`$\\\s]/g,
    (ch) => '%' + ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')
  )
}

/** A single-line value for a .desktop key. */
function desktopValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim()
}

function linuxLauncher(): string {
  if (process.env.APPIMAGE) return process.env.APPIMAGE
  if (existsSync('/usr/bin/nitorel-surf')) return '/usr/bin/nitorel-surf'
  return process.execPath
}

export function desktopEntry(title: string, url: string, launcher: string): string {
  return [
    '[Desktop Entry]',
    'Type=Application',
    `Name=${desktopValue(title)}`,
    `Comment=${desktopValue(url)}`,
    `Exec=${desktopExecArg(launcher)} ${desktopExecArg(encodeUnsafeUrlChars(url))}`,
    'Icon=nitorel-surf',
    'Terminal=false',
    'Categories=Network;WebBrowser;',
    'StartupWMClass=Nitorel Surf',
    ''
  ].join('\n')
}

/**
 * Puts a shortcut to the active page on the desktop (Windows) or in the app launcher (Linux).
 * Opening it starts Surf, or hands the link to the running Surf, with that page in a tab.
 */
export async function createShortcutForActivePage(): Promise<void> {
  const page = activeWebPage()
  if (!page) return warnNoPage()
  const name = shortcutFileName(page.title)
  try {
    let where: string
    if (process.platform === 'win32') {
      const file = join(app.getPath('desktop'), `${name}.lnk`)
      const ok = shell.writeShortcutLink(file, 'create', {
        target: process.execPath,
        args: page.url,
        description: page.url,
        icon: process.execPath,
        iconIndex: 0
      })
      if (!ok) throw new Error('shortcut was not written')
      where = pickLang('Masaüstüne eklendi', 'Added to Desktop')
    } else if (process.platform === 'linux') {
      const dir = join(app.getPath('home'), '.local', 'share', 'applications')
      await fs.mkdir(dir, { recursive: true })
      const slug =
        name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || 'sayfa'
      const file = join(dir, `nitorel-surf-${slug}-${Date.now().toString(36)}.desktop`)
      await fs.writeFile(file, desktopEntry(page.title, page.url, linuxLauncher()), { mode: 0o755 })
      where = pickLang('Uygulama menüsüne eklendi', 'Added to Application Menu')
    } else {
      return
    }
    const window = getMainWindow()
    const options = { type: 'info' as const, message: `${where}: ${name}`, detail: page.url }
    if (window && !window.isDestroyed()) void dialog.showMessageBox(window, options)
  } catch (error) {
    log.error('Failed to create a page shortcut:', error)
    dialog.showErrorBox(
      pickLang('Kısayol oluşturulamadı', 'Could not create shortcut'),
      String(error)
    )
  }
}
