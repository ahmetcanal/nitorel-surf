import { BrowserWindow, Menu, dialog, session, type Session } from 'electron'
import { realpath, open } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { pickLang } from '@deta/utils/i18n'
import { readClipboardText } from './clipboard'
import {
  EXTENSION_LAB_PARTITION,
  labWebUrl,
  inspectExtensionManifest,
  extensionPageUrl
} from './extensionLabPolicy'

// No app preload, no Surf protocol handlers, no copied cookies and no normal/incognito session.
let labSession: Session | undefined
let browser: BrowserWindow | undefined
let busy = false
const popups = new Map<string, Set<BrowserWindow>>()

function getLabSession(): Session {
  if (!labSession) {
    labSession = session.fromPartition(EXTENSION_LAB_PARTITION)
    labSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
    labSession.setPermissionCheckHandler(() => false)
  }
  return labSession
}

function notice(parent: BrowserWindow, title: string, message: string) {
  if (!parent.isDestroyed()) void dialog.showMessageBox(parent, { type: 'info', title, message })
}

function secureWindow(win: BrowserWindow, allowed: (url: string) => boolean) {
  const contents = win.webContents
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-attach-webview', (event) => event.preventDefault())
  contents.on('will-navigate', (event, url) => {
    if (!allowed(url)) event.preventDefault()
  })
  contents.on('will-redirect', (event, url) => {
    if (!allowed(url)) event.preventDefault()
  })
}

const windowPrefs = () => ({
  session: getLabSession(),
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  webSecurity: true,
  webviewTag: false
})

export function openExtensionLab(raw = 'https://example.com/'): void {
  const url = labWebUrl(raw) ?? 'https://example.com/'
  if (browser && !browser.isDestroyed()) {
    browser.focus()
    void browser.loadURL(url).catch(() => {})
    return
  }
  const win = new BrowserWindow({
    width: 1100,
    height: 760,
    title: pickLang('Nitorel Surf · Eklenti Laboratuvarı', 'Nitorel Surf · Extension Lab'),
    autoHideMenuBar: false,
    webPreferences: windowPrefs()
  })
  browser = win
  secureWindow(win, (value) => Boolean(labWebUrl(value)))
  win.on('page-title-updated', (event) => event.preventDefault())
  win.on('closed', () => {
    if (browser === win) browser = undefined
  })
  refreshLabMenu()
  void win
    .loadURL(url)
    .catch(() =>
      notice(
        win,
        pickLang('Sayfa yüklenemedi', 'Page failed to load'),
        pickLang('Bağlantıyı kontrol et.', 'Check the link.')
      )
    )
}

function openExtensionPage(parent: BrowserWindow, id: string, path: unknown) {
  const url = extensionPageUrl(id, path)
  if (!url || !getLabSession().extensions.getExtension(id)) return
  const win = new BrowserWindow({
    parent,
    width: 480,
    height: 650,
    title: pickLang('Eklenti · Deneysel', 'Extension · Experimental'),
    webPreferences: windowPrefs()
  })
  win.removeMenu()
  secureWindow(win, (candidate) => {
    try {
      const parsed = new URL(candidate)
      return parsed.protocol === 'chrome-extension:' && parsed.hostname === id
    } catch {
      return false
    }
  })
  let set = popups.get(id)
  if (!set) {
    set = new Set()
    popups.set(id, set)
  }
  set.add(win)
  win.on('closed', () => {
    set?.delete(win)
    if (!set?.size) popups.delete(id)
  })
  void win
    .loadURL(url)
    .catch(() =>
      notice(
        parent,
        pickLang('Eklenti', 'Extension'),
        pickLang('Eklenti sayfası açılamadı.', 'Could not open extension page.')
      )
    )
}

function refreshLabMenu() {
  if (!browser || browser.isDestroyed()) return
  const win = browser
  const entries = getLabSession().extensions.getAllExtensions()
  win.setMenu(
    Menu.buildFromTemplate([
      {
        label: pickLang('Gezinme', 'Navigate'),
        submenu: [
          {
            label: pickLang('Geri', 'Back'),
            click: () => {
              if (win.webContents.navigationHistory.canGoBack())
                win.webContents.navigationHistory.goBack()
            }
          },
          {
            label: pickLang('İleri', 'Forward'),
            click: () => {
              if (win.webContents.navigationHistory.canGoForward())
                win.webContents.navigationHistory.goForward()
            }
          },
          {
            label: pickLang('Yenile', 'Reload'),
            accelerator: 'CmdOrCtrl+R',
            click: () => win.webContents.reload()
          },
          {
            label: pickLang('Panodaki web adresini aç', 'Open web URL from clipboard'),
            click: async () => {
              const url = labWebUrl((await readClipboardText()).trim())
              if (win.isDestroyed()) return
              if (url)
                void win
                  .loadURL(url)
                  .catch(() =>
                    notice(
                      win,
                      pickLang('Sayfa yüklenemedi', 'Page failed to load'),
                      pickLang('Bağlantıyı kontrol et.', 'Check the link.')
                    )
                  )
              else
                notice(
                  win,
                  pickLang('Geçersiz adres', 'Invalid URL'),
                  pickLang(
                    'Panoya HTTP veya HTTPS adresi kopyala.',
                    'Copy an HTTP or HTTPS URL to the clipboard.'
                  )
                )
            }
          },
          {
            label: pickLang('Test sayfası', 'Test page'),
            click: () => {
              void win.loadURL('https://example.com/').catch(() => {})
            }
          },
          { label: pickLang('Kapat', 'Close'), role: 'close' }
        ]
      },
      {
        label: pickLang('Eklentiler', 'Extensions'),
        submenu: [
          {
            label: pickLang('Klasörden yükle…', 'Load from folder…'),
            click: () => {
              void installLabExtension(win)
            }
          },
          {
            label: pickLang('Yüklü eklentiler / kaldır…', 'Installed extensions / remove…'),
            click: () => {
              void manageLabExtensions(win)
            }
          },
          { type: 'separator' },
          ...entries.map((ext) => {
            const manifest = ext.manifest as {
              action?: { default_popup?: unknown }
              browser_action?: { default_popup?: unknown }
              page_action?: { default_popup?: unknown }
              options_ui?: { page?: unknown }
              options_page?: unknown
            }
            const popup =
              manifest.action?.default_popup ??
              manifest.browser_action?.default_popup ??
              manifest.page_action?.default_popup
            const options = manifest.options_ui?.page ?? manifest.options_page
            return {
              label: ext.name,
              submenu: [
                {
                  label: pickLang('Eklenti sayfası', 'Extension page'),
                  enabled: Boolean(extensionPageUrl(ext.id, popup)),
                  click: () => openExtensionPage(win, ext.id, popup)
                },
                {
                  label: pickLang('Ayarlar', 'Settings'),
                  enabled: Boolean(extensionPageUrl(ext.id, options)),
                  click: () => openExtensionPage(win, ext.id, options)
                }
              ]
            }
          })
        ]
      }
    ])
  )
  win.setMenuBarVisibility(true)
}

export async function installLabExtension(parent: BrowserWindow): Promise<void> {
  if (busy || parent.isDestroyed()) return
  busy = true
  try {
    const picked = await dialog.showOpenDialog(parent, {
      title: pickLang(
        'manifest.json içeren güvenilir eklenti klasörünü seç',
        'Select a trusted extension folder containing manifest.json'
      ),
      properties: ['openDirectory']
    })
    if (picked.canceled || !picked.filePaths[0] || parent.isDestroyed()) return
    const folder = await realpath(picked.filePaths[0])
    const manifestPath = await realpath(join(folder, 'manifest.json'))
    if (dirname(manifestPath) !== folder) {
      throw new Error(
        pickLang(
          'Manifest seçili klasörün içinde olmalı.',
          'Manifest must be inside the selected folder.'
        )
      )
    }
    const file = await open(manifestPath, 'r')
    let text: string
    try {
      const stat = await file.stat()
      if (!stat.isFile() || stat.size > 256 * 1024) {
        throw new Error(pickLang('Geçersiz manifest dosyası.', 'Invalid manifest file.'))
      }
      text = await file.readFile('utf8')
      if (Buffer.byteLength(text) > 256 * 1024) {
        throw new Error(pickLang('Manifest çok büyük.', 'Manifest is too large.'))
      }
    } finally {
      await file.close()
    }
    const info = inspectExtensionManifest(JSON.parse(text))
    const ses = getLabSession()
    if (ses.extensions.getAllExtensions().some((ext) => ext.path === folder)) {
      notice(
        parent,
        pickLang('Eklenti', 'Extension'),
        pickLang(
          'Bu klasör zaten yüklü. Güncellemek için önce kaldır.',
          'This folder is already loaded. Remove it first to update.'
        )
      )
      return
    }
    const confirm = await dialog.showMessageBox(parent, {
      type: 'warning',
      title: pickLang('Eklenti yükleme onayı', 'Confirm extension installation'),
      message: `${info.name} ${info.version} (MV${info.manifestVersion})`,
      detail: pickLang(
        `Bildirilen izinler ve site eşleşmeleri:\n${info.permissions.join('\n').slice(0, 5000) || 'Yok'}\n\nEklenti bu ayrı oturumdaki web sayfalarını okuyabilir ve değiştirebilir. Yalnızca kaynağına güvendiğin klasörleri yükle. Chrome API uyumluluğu garanti edilmez. Her açılışta yeniden onay gerekir.`,
        `Declared permissions and host matches:\n${info.permissions.join('\n').slice(0, 5000) || 'None'}\n\nThis extension can read and modify web pages in this isolated session. Only load folders from sources you trust. Chrome API compatibility is not guaranteed. Re-approval is required on each launch.`
      ),
      buttons: [pickLang('Vazgeç', 'Cancel'), pickLang('Yükle', 'Load')],
      defaultId: 0,
      cancelId: 0
    })
    if (confirm.response !== 1 || parent.isDestroyed()) return
    const ext = await ses.extensions.loadExtension(folder, { allowFileAccess: false })
    refreshLabMenu()
    notice(
      parent,
      pickLang('Eklenti yüklendi', 'Extension loaded'),
      pickLang(
        `${ext.name} · ${ext.version}\nYalnızca eklenti laboratuvarında etkin. Test etmek için sayfayı yenile.`,
        `${ext.name} · ${ext.version}\nActive only in Extension Lab. Reload the page to test.`
      )
    )
  } catch (error) {
    notice(
      parent,
      pickLang('Eklenti yüklenemedi', 'Could not load extension'),
      error instanceof Error ? error.message : String(error)
    )
  } finally {
    busy = false
  }
}

export async function manageLabExtensions(parent: BrowserWindow): Promise<void> {
  if (busy || parent.isDestroyed()) return
  busy = true
  try {
    const ses = getLabSession()
    const entries = ses.extensions.getAllExtensions()
    if (!entries.length) {
      notice(
        parent,
        pickLang('Eklentiler', 'Extensions'),
        pickLang('Bu oturumda etkin eklenti yok.', 'No active extensions in this session.')
      )
      return
    }
    const selected = await dialog.showMessageBox(parent, {
      type: 'info',
      title: pickLang('Yüklü eklentiler', 'Loaded extensions'),
      message: pickLang('Kaldırmak istediğin eklentiyi seç.', 'Select the extension to remove.'),
      detail: pickLang(
        'Kaldırma eklenti klasörünü veya tarayıcı verilerini silmez. Sayfaya enjekte edilmiş içerik yenileme ile temizlenir.',
        'Removing does not delete the extension folder or browser data. Injected content is cleared on page reload.'
      ),
      buttons: [
        pickLang('Vazgeç', 'Cancel'),
        ...entries.map((ext) => `${ext.name} (${ext.version})`)
      ],
      defaultId: 0,
      cancelId: 0
    })
    const ext = entries[selected.response - 1]
    if (!ext || parent.isDestroyed()) return
    for (const popup of popups.get(ext.id) ?? []) if (!popup.isDestroyed()) popup.close()
    ses.extensions.removeExtension(ext.id)
    refreshLabMenu()
    if (browser && !browser.isDestroyed()) browser.webContents.reload()
    notice(parent, pickLang('Eklenti kaldırıldı', 'Extension removed'), ext.name)
  } catch (error) {
    notice(parent, pickLang('Eklenti kaldırılamadı', 'Could not remove extension'), String(error))
  } finally {
    busy = false
  }
}
