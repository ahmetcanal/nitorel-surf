import { ipcMain as documentIPC } from 'electron'
import { isAbsolute as isDocumentAbsolute } from 'node:path'
import { getDocumentKind as droppedDocumentKind } from './localDocumentFormats'

import { IPC_EVENTS_MAIN } from '@deta/services/ipc'
import { registerDocument } from './localDocumentRegistry'
import { pickLocalDocuments } from './localDocumentPicker'
import { toggleZenMode } from './zenMode'
import {
  app,
  dialog,
  Menu,
  shell,
  type BrowserWindow,
  type OpenDialogOptions,
  type SaveDialogOptions,
  type MessageBoxOptions
} from 'electron'
import fs from 'node:fs/promises'
import { isMac } from '@deta/utils/system'
import { ipcSenders } from './ipcHandlers'
import { toggleAdblocker } from './adblocker'
import { join } from 'path'
import { createSettingsWindow } from './settingsWindow'
import { getUserConfig } from './config'
import { importFiles } from './importer'
import { useLogScope } from '@deta/utils'
import { getActiveViewWebContents, getMainWindow } from './mainWindow'
import {
  NITOREL_PROFILE,
  getNitorelAccount,
  notifyResult,
  selectionNote,
  sendToDump
} from './nitorelBridge'
import { getAccount, signIn, signOut } from './nitorelAccount'
import { clipPageToClipboard, clipToMarks, notifyClip } from './nitorelClipper'
import { exportBookmarksHtmlFromStore, importBookmarksHtmlToStore } from './surfCollectionsStore'
import { createIncognitoWindow } from './incognitoWindow'
import { createNormalBrowserWindow } from './normalWindow'
import { createShortcutForActivePage, translateActivePage } from './pageActions'
import { toggleReaderModeOnWebContents } from './readerMode'
import { openExtensionLab, installLabExtension, manageLabExtensions } from './extensionLab'
import { triggerAutofillForActiveTab } from './passwordAutofillController'
import { Notification } from 'electron'
import { menuShortcutCombo } from '../shared/shortcutPolicy'

const MAX_BOOKMARKS_FILE_BYTES = 10 * 1024 * 1024

function openBookmarkDialog(win: BrowserWindow | undefined, options: OpenDialogOptions) {
  return win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options)
}
function saveBookmarkDialog(win: BrowserWindow | undefined, options: SaveDialogOptions) {
  return win ? dialog.showSaveDialog(win, options) : dialog.showSaveDialog(options)
}
function bookmarkMessage(win: BrowserWindow | undefined, options: MessageBoxOptions) {
  return win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options)
}

async function importBookmarksHtmlDialog() {
  const win = getMainWindow()
  const picked = await openBookmarkDialog(win, {
    title: 'Yer İmlerini İçe Aktar (Chrome / Brave / Firefox HTML)',
    properties: ['openFile'],
    filters: [{ name: 'HTML Yer İmleri', extensions: ['html', 'htm'] }]
  })
  if (picked.canceled || !picked.filePaths[0]) return

  try {
    const filePath = picked.filePaths[0]
    const stat = await fs.stat(filePath)
    if (stat.size > MAX_BOOKMARKS_FILE_BYTES) {
      await bookmarkMessage(win, {
        type: 'warning',
        title: 'Yer İmleri İçe Aktarılamadı',
        message: 'Seçilen dosya 10 MB sınırını aşıyor.'
      })
      return
    }
    const html = await fs.readFile(filePath, 'utf-8')
    const summary = await importBookmarksHtmlToStore(html, (snapshot) => {
      ipcSenders.surfCollectionsChanged(snapshot)
    })
    await bookmarkMessage(win, {
      type: 'info',
      title: 'Yer İmleri İçe Aktarıldı',
      message: `${summary.foldersCreated} klasör ve ${summary.linksAdded} yer imi koleksiyonlara aktarıldı.`,
      detail:
        summary.duplicatesSkipped > 0
          ? `${summary.duplicatesSkipped} mevcut bağlantı tekrar eklenmedi.`
          : undefined
    })
  } catch (error) {
    log.error('Failed to import bookmarks HTML:', error)
    await bookmarkMessage(win, {
      type: 'error',
      title: 'Yer İmleri İçe Aktarılamadı',
      message: 'HTML yer imi dosyası okunurken bir hata oluştu.'
    })
  }
}

async function exportBookmarksHtmlDialog() {
  const win = getMainWindow()
  try {
    const { html, folderCount, linkCount } = await exportBookmarksHtmlFromStore()
    const picked = await saveBookmarkDialog(win, {
      title: 'Yer İmlerini Dışa Aktar (HTML)',
      defaultPath: 'nitorel-surf-yer-imleri.html',
      filters: [{ name: 'HTML Yer İmleri', extensions: ['html'] }]
    })
    if (picked.canceled || !picked.filePath) return
    await fs.writeFile(picked.filePath, html, 'utf-8')
    await bookmarkMessage(win, {
      type: 'info',
      title: 'Yer İmleri Dışa Aktarıldı',
      message: `${folderCount} klasör ve ${linkCount} yer imi HTML olarak kaydedildi.`
    })
  } catch (error) {
    log.error('Failed to export bookmarks HTML:', error)
    await bookmarkMessage(win, {
      type: 'error',
      title: 'Yer İmleri Dışa Aktarılamadı',
      message: 'HTML yer imi dosyası kaydedilirken bir hata oluştu.'
    })
  }
}

const log = useLogScope('Main App Menu')

let appMenu: AppMenu | null = null

interface MenuConfig {
  id?: string
  label?: string
  role?: Electron.MenuItemConstructorOptions['role']
  type?: 'separator' | 'submenu' | 'checkbox' | 'radio' | undefined
  accelerator?: string
  click?: () => void
  submenu?: MenuConfig[]
  checked?: boolean
}

class AppMenu {
  private menu: Electron.Menu | null = null
  private template: MenuConfig[] = []

  constructor() {
    this.initializeTemplate()
  }

  private initializeTemplate(): void {
    this.template = [
      this.getSurfMenu(),
      this.getFileMenu(),
      this.getEditMenu(),
      this.getViewMenu(),
      this.getNavigateMenu(),
      this.getWindowMenu(),
      this.getToolsMenu(),
      this.getNitorelMenu()
    ]
  }

  public buildMenu(): void {
    // Set initial checkbox states based on user config
    this.updateCheckboxStates()
    const overrides = getUserConfig().settings.shortcut_overrides
    const resolve = (items: MenuConfig[]): MenuConfig[] =>
      items.map((item) => ({
        ...item,
        ...(item.accelerator
          ? { accelerator: menuShortcutCombo(item.accelerator, overrides) }
          : {}),
        ...(item.submenu ? { submenu: resolve(item.submenu) } : {})
      }))
    this.menu = Menu.buildFromTemplate(resolve(this.template))
    Menu.setApplicationMenu(this.menu)
  }

  private updateCheckboxStates(): void {
    const userConfig = getUserConfig()
    const isVertical = userConfig.settings.tabs_orientation === 'vertical'

    // Update the checkbox state for "Show Tabs in Sidebar"
    for (const menuItem of this.template) {
      if (menuItem.submenu) {
        const tabsMenuItem = menuItem.submenu.find((item) => item.id === 'showTabsInSidebar')
        if (tabsMenuItem) {
          tabsMenuItem.checked = isVertical
          break
        }
      }
    }
  }

  public updateMenuItem(id: string, newLabel: string): void {
    for (const menuItem of this.template) {
      if (menuItem.submenu) {
        const item = menuItem.submenu.find((item) => item.id === id)
        if (item) {
          item.label = newLabel
          break
        }
      }
    }
    this.buildMenu()
  }

  public updateTabOrientationMenuItem(): void {
    const userConfig = getUserConfig()
    const isVertical = userConfig.settings.tabs_orientation === 'vertical'

    // Update the checkbox state for "Show Tabs in Sidebar"
    for (const menuItem of this.template) {
      if (menuItem.submenu) {
        const tabsMenuItem = menuItem.submenu.find((item) => item.id === 'showTabsInSidebar')
        if (tabsMenuItem) {
          tabsMenuItem.checked = isVertical
          break
        }
      }
    }
    this.buildMenu()
  }

  public getMenu(): Electron.Menu | null {
    return this.menu
  }

  private createDataLocationMenuItem(): MenuConfig {
    const userDataPath = app.getPath('userData')
    const surfDataPath = join(userDataPath, 'sffs_backend')
    const label = isMac()
      ? 'Nitorel Surf Verilerini Finder’da Göster'
      : 'Nitorel Surf Verilerini Dosya Yöneticisinde Göster'

    return {
      label,
      click: () => shell.openPath(surfDataPath)
    }
  }

  private getSurfMenu(isMacApp = isMac()): MenuConfig {
    const surfItems = [
      ...(isMacApp
        ? ([
            { label: 'Nitorel Surf Hakkında', role: 'about' },
            { type: 'separator' }
          ] as MenuConfig[])
        : []),
      {
        label: 'Ayarlar',
        accelerator: 'CmdOrCtrl+,',
        click: () => createSettingsWindow()
      },
      { type: 'separator' },
      this.createDataLocationMenuItem(),
      // {
      //   label: 'Invite Friends',
      //   click: () => ipcSenders.openInvitePage()
      // },
      ...(isMacApp
        ? [
            { type: 'separator' },
            { role: 'services', label: 'Servisler' },
            { type: 'separator' },
            {
              label: 'Nitorel Surf’ü Gizle',
              accelerator: 'CmdOrCtrl+H',
              role: 'hide'
            },
            {
              label: 'Diğerlerini Gizle',
              accelerator: 'CmdOrCtrl+Shift+H',
              role: 'hideOthers'
            },
            { label: 'Tümünü Göster', role: 'unhide' }
          ]
        : []),
      { type: 'separator' },
      { label: 'Nitorel Surf’ten Çık', role: 'quit' }
    ]

    return {
      label: isMacApp ? app.name : 'Nitorel Surf',
      submenu: surfItems as MenuConfig[]
    }
  }

  private getFileMenu(): MenuConfig {
    return {
      label: 'Dosya',
      submenu: [
        ...(isMac()
          ? ([
              { label: 'Pencereyi Kapat', role: 'close', accelerator: 'CmdOrCtrl+Shift+W' }
            ] as MenuConfig[])
          : []),
        {
          label: 'Yeni Sekme',
          accelerator: 'CmdOrCtrl+T',
          click: () => ipcSenders.createNewTab()
        },
        {
          label: 'Yeni Pencere',
          accelerator: 'CmdOrCtrl+N',
          click: () => createNormalBrowserWindow()
        },
        {
          label: 'Yeni Gizli Pencere',
          accelerator: 'CmdOrCtrl+Shift+P',
          click: () => createIncognitoWindow()
        },
        {
          label: 'Sekmeyi Kapat',
          accelerator: 'CmdOrCtrl+W',
          click: () => ipcSenders.closeActiveTab()
        },
        { type: 'separator' },
        {
          label: 'Ekran Görüntüsü Al…',
          accelerator: 'CmdOrCtrl+Shift+1',
          click: () => ipcSenders.startScreenshotPicker()
        },
        {
          id: 'openLocalDocument',
          label: 'Yerel Belge Aç…',
          accelerator: 'CmdOrCtrl+O',
          click: async () => {
            const window = getMainWindow()
            if (!window || window.isDestroyed()) return

            const paths = await pickLocalDocuments(window)

            if (paths.length) {
              for (const filePath of paths) {
                if (window.isDestroyed()) break
                try {
                  const url = registerDocument(filePath)

                  IPC_EVENTS_MAIN.newWindowRequest.sendToWebContents(window.webContents, {
                    url,
                    disposition: 'foreground-tab',
                    webContentsId: window.webContents.id,
                    source: 'local-document'
                  })
                } catch (error) {
                  log.error('Failed to register local document:', error)
                }
              }
            }
          }
        },
        {
          id: 'importFiles',
          label: 'Dosya İçe Aktar',
          click: () => importFiles()
        },
        {
          id: 'importBookmarksHtml',
          label: 'Yer İmlerini İçe Aktar (HTML)…',
          click: () => void importBookmarksHtmlDialog()
        },
        {
          id: 'openBrowserMigration',
          label: 'Başka Tarayıcıdan Aktar ve Şifre Kasası…',
          click: () => createSettingsWindow('passwords')
        },
        {
          id: 'exportBookmarksHtml',
          label: 'Yer İmlerini Dışa Aktar (HTML)…',
          click: () => void exportBookmarksHtmlDialog()
        },
        { type: 'separator' },
        ...(isMac()
          ? []
          : ([
              {
                id: 'createPageShortcut',
                label:
                  process.platform === 'win32'
                    ? 'Sayfaya Masaüstü Kısayolu Oluştur'
                    : 'Sayfaya Uygulama Kısayolu Oluştur',
                click: () => void createShortcutForActivePage()
              }
            ] as MenuConfig[])),
        {
          id: 'printPage',
          label: 'Yazdır / PDF Kaydet…',
          accelerator: 'CmdOrCtrl+P',
          click: () => ipcSenders.printActivePage()
        },
        ...(isMac() ? [] : [{ type: 'separator' }, { label: 'Çıkış', role: 'quit' }])
      ] as MenuConfig[]
    }
  }

  private getEditMenu(): MenuConfig {
    return {
      label: 'Düzen',
      submenu: [
        { label: 'Geri Al', role: 'undo' },
        { label: 'Yinele', role: 'redo' },
        { type: 'separator' },
        { label: 'Kes', role: 'cut' },
        { label: 'Kopyala', role: 'copy' },
        { label: 'Yapıştır', role: 'paste' },
        { label: 'Sil', role: 'delete' },
        { label: 'Tümünü Seç', role: 'selectAll' },
        { type: 'separator' },
        {
          label: 'Sayfada Bul',
          accelerator: 'CmdOrCtrl+F',
          click: () => ipcSenders.findInPage()
        },
        {
          label: 'Adresi Kopyala',
          accelerator: 'CmdOrCtrl+Shift+C',
          click: () => ipcSenders.copyActiveTabURL()
        },
        {
          label: 'Haftalık Ajanda',
          accelerator: 'CmdOrCtrl+Shift+A',
          click: () => ipcSenders.openAgenda()
        }
      ]
    }
  }

  private getViewMenu(): MenuConfig {
    return {
      label: 'Görünüm',
      submenu: [
        {
          id: 'showTabsInSidebar',
          label: 'Sekmeleri Kenar Çubuğunda Göster',
          type: 'checkbox',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: () => ipcSenders.toggleTabsPosition()
        },
        {
          label: 'Kompakt / Odak Modu',
          accelerator: 'CmdOrCtrl+Alt+C',
          click: () => ipcSenders.toggleCompactMode()
        },
        {
          label: 'Yan Yana Böl (Split View)',
          accelerator: 'CmdOrCtrl+Alt+V',
          click: () => ipcSenders.toggleSplitView()
        },
        {
          label: 'Okuyucu Modu',
          accelerator: 'Alt+R',
          click: () => {
            const active = getActiveViewWebContents()
            if (active) void toggleReaderModeOnWebContents(active)
          }
        },
        {
          id: 'translatePage',
          label: 'Sayfayı Çevir',
          click: () => translateActivePage()
        },
        {
          label: 'Klavye Kısayolları',
          accelerator: 'F1',
          click: () => ipcSenders.openCheatSheet()
        },
        { type: 'separator' },
        {
          label: 'Zen Modu (F8)',
          click: () => {
            const win = getMainWindow()
            if (win) toggleZenMode(win)
          }
        },
        { label: 'Tam Ekran', role: 'togglefullscreen' },
        {
          label: 'Geliştirici Araçları',
          accelerator: isMac() ? 'Cmd+Option+I' : 'Ctrl+Shift+I',
          click: () => ipcSenders.openDevTools()
        }
      ]
    }
  }

  private getNavigateMenu(): MenuConfig {
    return {
      label: 'Gezinti',
      submenu: [
        // {
        //   label: 'My Stuff',
        //   accelerator: 'CmdOrCtrl+O',
        //   click: () => ipcSenders.openOasis()
        // },
        {
          label: 'Sekmelerde Ara',
          accelerator: 'CmdOrCtrl+K',
          click: () => ipcSenders.openTabSearch()
        },
        {
          label: 'Komut Paleti',
          accelerator: 'CmdOrCtrl+Shift+K',
          click: () => ipcSenders.openCommandPalette()
        },
        {
          label: 'Tarama Geçmişi',
          accelerator: 'CmdOrCtrl+Y',
          click: () => ipcSenders.openHistory()
        },
        {
          label: 'İndirilenler',
          accelerator: 'CmdOrCtrl+J',
          click: () => ipcSenders.openDownloads()
        },
        {
          label: 'Okuma Listesi ve Vurgular',
          accelerator: 'CmdOrCtrl+Shift+B',
          click: () => ipcSenders.openReadingList()
        },
        { type: 'separator' },
        {
          label: 'Sekmeyi Yenile',
          accelerator: 'CmdOrCtrl+R',
          click: () => ipcSenders.reloadActiveTab()
        },
        {
          label: 'Sekmeyi Zorla Yenile',
          accelerator: 'CmdOrCtrl+Shift+R',
          click: () => ipcSenders.reloadActiveTab(true)
        }
      ]
    }
  }

  private getNitorelMenu(): MenuConfig {
    const openProfile = () => ipcSenders.openURL(NITOREL_PROFILE, true)
    return {
      label: 'Nitorel',
      submenu: [
        {
          label: "Sayfayı Marks'a ekle (.md)",
          accelerator: 'CmdOrCtrl+Shift+M',
          click: async () => {
            const contents = getActiveViewWebContents()
            if (!contents) return
            notifyClip(await clipToMarks(contents))
          }
        },
        {
          label: "Seçimi Dump'a gönder",
          accelerator: 'CmdOrCtrl+Shift+D',
          click: async () => {
            const contents = getActiveViewWebContents()
            if (!contents) return
            let selection: string
            try {
              selection = await contents.executeJavaScript(
                'String(window.getSelection() ?? "")',
                true
              )
            } catch (error) {
              log.error('Failed to read active page selection for Dump', error)
              new Notification({
                title: 'Nitorel Dump',
                body: `Seçim okunamadı: ${error instanceof Error ? error.message : String(error)}`,
                silent: true
              }).show()
              return
            }
            if (!selection.trim()) {
              new Notification({
                title: 'Nitorel Dump',
                body: 'Önce metin seç.',
                silent: true
              }).show()
              return
            }
            notifyResult(
              'Dump',
              await sendToDump(selectionNote(selection, contents.getTitle(), contents.getURL())),
              openProfile
            )
          }
        },
        { type: 'separator' },
        {
          label: "Nitorel Profil'i aç",
          accelerator: 'CmdOrCtrl+Shift+N',
          click: openProfile
        },
        {
          label: 'Sayfayı Markdown Olarak Kopyala',
          click: async () => {
            const contents = getActiveViewWebContents()
            if (!contents || contents.isDestroyed()) return
            const res = await clipPageToClipboard(contents)
            new Notification({
              title: 'Nitorel Surf',
              body: res.ok
                ? 'Sayfa Markdown olarak panoya kopyalandı.'
                : res.warning || 'Sayfa Markdown olarak kopyalanamadı.',
              silent: true
            }).show()
          }
        },
        {
          label: 'Nitorel ayarları (Marks, .md)',
          click: () => createSettingsWindow('nitorel')
        },
        {
          label: 'Nitorel ile giriş yap (senkron)',
          click: async () => {
            try {
              const account = await signIn(getMainWindow() ?? undefined)
              new Notification({
                title: 'Nitorel',
                body: account.signedIn ? `Giriş yapıldı: ${account.email}` : 'Giriş yapılamadı.',
                silent: true
              }).show()
            } catch (err) {
              if (String(err).includes('cancelled')) return
              new Notification({
                title: 'Nitorel',
                body: `Giriş yapılamadı: ${err}`,
                silent: true
              }).show()
            }
          }
        },
        {
          label: 'Nitorel hesabından çıkış yap',
          click: async () => {
            const account = await getAccount()
            if (!account.signedIn) return
            await signOut()
            new Notification({
              title: 'Nitorel',
              body: 'Surf hesaptan çıkış yaptı.',
              silent: true
            }).show()
          }
        },
        {
          label: 'Oturumu kontrol et',
          click: async () => {
            let body: string
            let signedOut = false
            try {
              const account = await getNitorelAccount()
              signedOut = !account
              body = account
                ? `Bağlı: ${account.email || account.id}`
                : "Oturum yok: Profil'den giriş yap."
            } catch (error) {
              log.error('Nitorel session check failed', error)
              body = `Oturum kontrol edilemedi: ${error instanceof Error ? error.message : String(error)}`
            }
            new Notification({
              title: 'Nitorel',
              body,
              silent: true
            }).show()
            if (signedOut) openProfile()
          }
        }
      ]
    }
  }

  private getToolsMenu(): MenuConfig {
    return {
      label: 'Araçlar',
      submenu: [
        {
          id: 'autofillPassword',
          label: 'Şifre Doldur (Kasa)',
          accelerator: 'CmdOrCtrl+Shift+L',
          click: () => void triggerAutofillForActiveTab()
        },
        {
          id: 'managePasswords',
          label: 'Şifre Kasası ve Tarayıcı Geçişi…',
          click: () => createSettingsWindow('passwords')
        },
        { type: 'separator' },
        {
          label: 'Eklentiler (Deneysel)',
          submenu: [
            { label: 'Eklenti laboratuvarını aç', click: () => openExtensionLab() },
            {
              label: 'Klasörden yükle…',
              click: () => {
                const win = getMainWindow()
                if (win) void installLabExtension(win)
              }
            },
            {
              label: 'Yüklü eklentiler / kaldır…',
              click: () => {
                const win = getMainWindow()
                if (win) void manageLabExtensions(win)
              }
            }
          ]
        },
        { type: 'separator' },
        {
          id: 'adblocker',
          // this will automatically change to the correct label on startup
          // based on the previous stored state when the adblocker is initialized
          label: 'Reklam Engelleyiciyi Aç',
          click: () => toggleAdblocker('persist:horizon')
        },
        { type: 'separator' },
        {
          label: 'Uygulamayı Yenile',
          role: 'reload',
          accelerator: 'CmdOrCtrl+Alt+R'
        },
        {
          label: 'Uygulamayı Zorla Yenile',
          role: 'forceReload',
          accelerator: 'CmdOrCtrl+Alt+Shift+R'
        },
        {
          label: 'Nitorel Surf Geliştirici Araçları',
          accelerator: isMac() ? 'Cmd+Shift+I' : 'Option+Shift+I',
          role: 'toggleDevTools'
        }
      ]
    }
  }

  private getWindowMenu(): MenuConfig {
    return {
      label: 'Pencere',
      submenu: [
        { label: 'Simge Durumuna Küçült', role: 'minimize' },
        { label: 'Yakınlaştır', role: 'zoom' },
        ...(isMac()
          ? ([
              { type: 'separator' },
              { label: 'Tümünü Öne Getir', role: 'front' },
              { type: 'separator' },
              { label: 'Pencere', role: 'window' }
            ] as MenuConfig[])
          : [{ label: 'Kapat', role: 'close' as const }])
      ]
    }
  }
}

export const getAppMenu = (): Electron.Menu | null => {
  if (!appMenu) return null
  return appMenu.getMenu()
}

export const setAppMenu = (): void => {
  appMenu = new AppMenu()
  appMenu.buildMenu()
}

export const refreshShortcutMenu = (): void => appMenu?.buildMenu()

export const changeMenuItemLabel = (id: string, newLabel: string): void => {
  appMenu?.updateMenuItem(id, newLabel)
}

export const updateTabOrientationMenuItem = (): void => {
  appMenu?.updateTabOrientationMenuItem()
}

documentIPC.on('local-document:drop', (event, paths: unknown) => {
  const window = getMainWindow()
  if (!window || window.isDestroyed()) return
  if (event.senderFrame !== event.sender.mainFrame) return
  if (!Array.isArray(paths) || paths.length > 32) return

  const sender = event.sender
  const trustedCore = sender.id === window.webContents.id
  const trustedPage = sender.id === getActiveViewWebContents()?.id

  if (!trustedCore && !trustedPage) return

  for (const filePath of new Set(paths)) {
    if (typeof filePath !== 'string') continue
    if (!isDocumentAbsolute(filePath)) continue
    if (!droppedDocumentKind(filePath)) continue

    try {
      const url = registerDocument(filePath)

      IPC_EVENTS_MAIN.newWindowRequest.sendToWebContents(window.webContents, {
        url,
        disposition: 'foreground-tab',
        webContentsId: window.webContents.id,
        source: 'local-document'
      })
    } catch (error) {
      log.error('Failed to register dropped local document:', error)
    }
  }
})
