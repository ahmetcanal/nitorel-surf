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
import { pickLang } from '@deta/utils/i18n'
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
    title: pickLang(
      'Yer İmlerini İçe Aktar (Chrome / Brave / Firefox HTML)',
      'Import Bookmarks (Chrome / Brave / Firefox HTML)'
    ),
    properties: ['openFile'],
    filters: [{ name: pickLang('HTML Yer İmleri', 'HTML Bookmarks'), extensions: ['html', 'htm'] }]
  })
  if (picked.canceled || !picked.filePaths[0]) return

  try {
    const filePath = picked.filePaths[0]
    const stat = await fs.stat(filePath)
    if (stat.size > MAX_BOOKMARKS_FILE_BYTES) {
      await bookmarkMessage(win, {
        type: 'warning',
        title: pickLang('Yer İmleri İçe Aktarılamadı', 'Could Not Import Bookmarks'),
        message: pickLang(
          'Seçilen dosya 10 MB sınırını aşıyor.',
          'The selected file exceeds the 10 MB limit.'
        )
      })
      return
    }
    const html = await fs.readFile(filePath, 'utf-8')
    const summary = await importBookmarksHtmlToStore(html, (snapshot) => {
      ipcSenders.surfCollectionsChanged(snapshot)
    })
    await bookmarkMessage(win, {
      type: 'info',
      title: pickLang('Yer İmleri İçe Aktarıldı', 'Bookmarks Imported'),
      message: pickLang(
        `${summary.foldersCreated} klasör ve ${summary.linksAdded} yer imi koleksiyonlara aktarıldı.`,
        `Imported ${summary.foldersCreated} folders and ${summary.linksAdded} bookmarks into collections.`
      ),
      detail:
        summary.duplicatesSkipped > 0
          ? pickLang(
              `${summary.duplicatesSkipped} mevcut bağlantı tekrar eklenmedi.`,
              `${summary.duplicatesSkipped} existing links were skipped.`
            )
          : undefined
    })
  } catch (error) {
    log.error('Failed to import bookmarks HTML:', error)
    await bookmarkMessage(win, {
      type: 'error',
      title: pickLang('Yer İmleri İçe Aktarılamadı', 'Could Not Import Bookmarks'),
      message: pickLang(
        'HTML yer imi dosyası okunurken bir hata oluştu.',
        'An error occurred while reading the HTML bookmarks file.'
      )
    })
  }
}

async function exportBookmarksHtmlDialog() {
  const win = getMainWindow()
  try {
    const { html, folderCount, linkCount } = await exportBookmarksHtmlFromStore()
    const picked = await saveBookmarkDialog(win, {
      title: pickLang('Yer İmlerini Dışa Aktar (HTML)', 'Export Bookmarks (HTML)'),
      defaultPath: 'nitorel-surf-yer-imleri.html',
      filters: [{ name: pickLang('HTML Yer İmleri', 'HTML Bookmarks'), extensions: ['html'] }]
    })
    if (picked.canceled || !picked.filePath) return
    await fs.writeFile(picked.filePath, html, 'utf-8')
    await bookmarkMessage(win, {
      type: 'info',
      title: pickLang('Yer İmleri Dışa Aktarıldı', 'Bookmarks Exported'),
      message: pickLang(
        `${folderCount} klasör ve ${linkCount} yer imi HTML olarak kaydedildi.`,
        `Saved ${folderCount} folders and ${linkCount} bookmarks as HTML.`
      )
    })
  } catch (error) {
    log.error('Failed to export bookmarks HTML:', error)
    await bookmarkMessage(win, {
      type: 'error',
      title: pickLang('Yer İmleri Dışa Aktarılamadı', 'Could Not Export Bookmarks'),
      message: pickLang(
        'HTML yer imi dosyası kaydedilirken bir hata oluştu.',
        'An error occurred while saving the HTML bookmarks file.'
      )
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
    this.initializeTemplate()
    this.renderMenu()
  }

  private renderMenu(): void {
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
    this.renderMenu()
  }

  public updateTabOrientationMenuItem(): void {
    this.renderMenu()
  }

  public getMenu(): Electron.Menu | null {
    return this.menu
  }

  private createDataLocationMenuItem(): MenuConfig {
    const userDataPath = app.getPath('userData')
    const surfDataPath = join(userDataPath, 'sffs_backend')
    const label = isMac()
      ? pickLang('Nitorel Surf Verilerini Finder’da Göster', 'Show Nitorel Surf Data in Finder')
      : pickLang(
          'Nitorel Surf Verilerini Dosya Yöneticisinde Göster',
          'Show Nitorel Surf Data in File Manager'
        )

    return {
      label,
      click: () => shell.openPath(surfDataPath)
    }
  }

  private getSurfMenu(isMacApp = isMac()): MenuConfig {
    const surfItems = [
      ...(isMacApp
        ? ([
            { label: pickLang('Nitorel Surf Hakkında', 'About Nitorel Surf'), role: 'about' },
            { type: 'separator' }
          ] as MenuConfig[])
        : []),
      {
        label: pickLang('Ayarlar', 'Settings'),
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
            { role: 'services', label: pickLang('Servisler', 'Services') },
            { type: 'separator' },
            {
              label: pickLang('Nitorel Surf’ü Gizle', 'Hide Nitorel Surf'),
              accelerator: 'CmdOrCtrl+H',
              role: 'hide'
            },
            {
              label: pickLang('Diğerlerini Gizle', 'Hide Others'),
              accelerator: 'CmdOrCtrl+Shift+H',
              role: 'hideOthers'
            },
            { label: pickLang('Tümünü Göster', 'Show All'), role: 'unhide' }
          ]
        : []),
      { type: 'separator' },
      { label: pickLang('Nitorel Surf’ten Çık', 'Quit Nitorel Surf'), role: 'quit' }
    ]

    return {
      label: isMacApp ? app.name : 'Nitorel Surf',
      submenu: surfItems as MenuConfig[]
    }
  }

  private getFileMenu(): MenuConfig {
    return {
      label: pickLang('Dosya', 'File'),
      submenu: [
        ...(isMac()
          ? ([
              {
                label: pickLang('Pencereyi Kapat', 'Close Window'),
                role: 'close',
                accelerator: 'CmdOrCtrl+Shift+W'
              }
            ] as MenuConfig[])
          : []),
        {
          label: pickLang('Yeni Sekme', 'New Tab'),
          accelerator: 'CmdOrCtrl+T',
          click: () => ipcSenders.createNewTab()
        },
        {
          label: pickLang('Yeni Pencere', 'New Window'),
          accelerator: 'CmdOrCtrl+N',
          click: () => createNormalBrowserWindow()
        },
        {
          label: pickLang('Yeni Gizli Pencere', 'New Private Window'),
          accelerator: 'CmdOrCtrl+Shift+P',
          click: () => createIncognitoWindow()
        },
        {
          label: pickLang('Sekmeyi Kapat', 'Close Tab'),
          accelerator: 'CmdOrCtrl+W',
          click: () => ipcSenders.closeActiveTab()
        },
        { type: 'separator' },
        {
          label: pickLang('Ekran Görüntüsü Al…', 'Take Screenshot…'),
          accelerator: 'CmdOrCtrl+Shift+1',
          click: () => ipcSenders.startScreenshotPicker()
        },
        {
          id: 'openLocalDocument',
          label: pickLang('Yerel Belge Aç…', 'Open Local Document…'),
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
          label: pickLang('Dosya İçe Aktar', 'Import Files'),
          click: () => importFiles()
        },
        {
          id: 'importBookmarksHtml',
          label: pickLang('Yer İmlerini İçe Aktar (HTML)…', 'Import Bookmarks (HTML)…'),
          click: () => void importBookmarksHtmlDialog()
        },
        {
          id: 'openBrowserMigration',
          label: pickLang(
            'Başka Tarayıcıdan Aktar ve Şifre Kasası…',
            'Import from Another Browser & Password Vault…'
          ),
          click: () => createSettingsWindow('passwords')
        },
        {
          id: 'exportBookmarksHtml',
          label: pickLang('Yer İmlerini Dışa Aktar (HTML)…', 'Export Bookmarks (HTML)…'),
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
                    ? pickLang(
                        'Sayfaya Masaüstü Kısayolu Oluştur',
                        'Create Desktop Shortcut for Page'
                      )
                    : pickLang('Sayfaya Uygulama Kısayolu Oluştur', 'Create App Shortcut for Page'),
                click: () => void createShortcutForActivePage()
              }
            ] as MenuConfig[])),
        {
          id: 'printPage',
          label: pickLang('Yazdır / PDF Kaydet…', 'Print / Save as PDF…'),
          accelerator: 'CmdOrCtrl+P',
          click: () => ipcSenders.printActivePage()
        },
        ...(isMac()
          ? []
          : [{ type: 'separator' }, { label: pickLang('Çıkış', 'Exit'), role: 'quit' }])
      ] as MenuConfig[]
    }
  }

  private getEditMenu(): MenuConfig {
    return {
      label: pickLang('Düzen', 'Edit'),
      submenu: [
        { label: pickLang('Geri Al', 'Undo'), role: 'undo' },
        { label: pickLang('Yinele', 'Redo'), role: 'redo' },
        { type: 'separator' },
        { label: pickLang('Kes', 'Cut'), role: 'cut' },
        { label: pickLang('Kopyala', 'Copy'), role: 'copy' },
        { label: pickLang('Yapıştır', 'Paste'), role: 'paste' },
        { label: pickLang('Sil', 'Delete'), role: 'delete' },
        { label: pickLang('Tümünü Seç', 'Select All'), role: 'selectAll' },
        { type: 'separator' },
        {
          label: pickLang('Sayfada Bul', 'Find in Page'),
          accelerator: 'CmdOrCtrl+F',
          click: () => ipcSenders.findInPage()
        },
        {
          label: pickLang('Adresi Kopyala', 'Copy URL'),
          accelerator: 'CmdOrCtrl+Shift+C',
          click: () => ipcSenders.copyActiveTabURL()
        },
        {
          label: pickLang('Haftalık Ajanda', 'Weekly Agenda'),
          accelerator: 'CmdOrCtrl+Shift+A',
          click: () => ipcSenders.openAgenda()
        }
      ]
    }
  }

  private getViewMenu(): MenuConfig {
    return {
      label: pickLang('Görünüm', 'View'),
      submenu: [
        {
          id: 'showTabsInSidebar',
          label: pickLang('Sekmeleri Kenar Çubuğunda Göster', 'Show Tabs in Sidebar'),
          type: 'checkbox',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: () => ipcSenders.toggleTabsPosition()
        },
        {
          label: pickLang('Kompakt / Odak Modu', 'Compact / Focus Mode'),
          accelerator: 'CmdOrCtrl+Alt+C',
          click: () => ipcSenders.toggleCompactMode()
        },
        {
          label: pickLang('Yan Yana Böl (Split View)', 'Split View'),
          accelerator: 'CmdOrCtrl+Alt+V',
          click: () => ipcSenders.toggleSplitView()
        },
        {
          label: pickLang('Okuyucu Modu', 'Reader Mode'),
          accelerator: 'Alt+R',
          click: () => {
            const active = getActiveViewWebContents()
            if (active) void toggleReaderModeOnWebContents(active)
          }
        },
        {
          id: 'translatePage',
          label: pickLang('Sayfayı Çevir', 'Translate Page'),
          click: () => translateActivePage()
        },
        {
          label: pickLang('Klavye Kısayolları', 'Keyboard Shortcuts'),
          accelerator: 'F1',
          click: () => ipcSenders.openCheatSheet()
        },
        { type: 'separator' },
        {
          label: pickLang('Zen Modu (F8)', 'Zen Mode (F8)'),
          click: () => {
            const win = getMainWindow()
            if (win) toggleZenMode(win)
          }
        },
        { label: pickLang('Tam Ekran', 'Toggle Full Screen'), role: 'togglefullscreen' },
        {
          label: pickLang('Geliştirici Araçları', 'Developer Tools'),
          accelerator: isMac() ? 'Cmd+Option+I' : 'Ctrl+Shift+I',
          click: () => ipcSenders.openDevTools()
        }
      ]
    }
  }

  private getNavigateMenu(): MenuConfig {
    return {
      label: pickLang('Gezinti', 'Navigate'),
      submenu: [
        // {
        //   label: 'My Stuff',
        //   accelerator: 'CmdOrCtrl+O',
        //   click: () => ipcSenders.openOasis()
        // },
        {
          label: pickLang('Sekmelerde Ara', 'Search Tabs'),
          accelerator: 'CmdOrCtrl+K',
          click: () => ipcSenders.openTabSearch()
        },
        {
          label: pickLang('Komut Paleti', 'Command Palette'),
          accelerator: 'CmdOrCtrl+Shift+K',
          click: () => ipcSenders.openCommandPalette()
        },
        {
          label: pickLang('Tarama Geçmişi', 'Browsing History'),
          accelerator: 'CmdOrCtrl+Y',
          click: () => ipcSenders.openHistory()
        },
        {
          label: pickLang('İndirilenler', 'Downloads'),
          accelerator: 'CmdOrCtrl+J',
          click: () => ipcSenders.openDownloads()
        },
        {
          label: pickLang('Okuma Listesi ve Vurgular', 'Reading List & Highlights'),
          accelerator: 'CmdOrCtrl+Shift+B',
          click: () => ipcSenders.openReadingList()
        },
        { type: 'separator' },
        {
          label: pickLang('Sekmeyi Yenile', 'Reload Tab'),
          accelerator: 'CmdOrCtrl+R',
          click: () => ipcSenders.reloadActiveTab()
        },
        {
          label: pickLang('Sekmeyi Zorla Yenile', 'Force Reload Tab'),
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
          label: pickLang("Sayfayı Marks'a ekle (.md)", 'Save Page to Marks (.md)'),
          accelerator: 'CmdOrCtrl+Shift+M',
          click: async () => {
            const contents = getActiveViewWebContents()
            if (!contents) return
            notifyClip(await clipToMarks(contents))
          }
        },
        {
          label: pickLang("Seçimi Dump'a gönder", 'Send Selection to Dump'),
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
                body: pickLang(
                  `Seçim okunamadı: ${error instanceof Error ? error.message : String(error)}`,
                  `Could not read selection: ${error instanceof Error ? error.message : String(error)}`
                ),
                silent: true
              }).show()
              return
            }
            if (!selection.trim()) {
              new Notification({
                title: 'Nitorel Dump',
                body: pickLang('Önce metin seç.', 'Select some text first.'),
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
          label: pickLang("Nitorel Profil'i aç", 'Open Nitorel Profile'),
          accelerator: 'CmdOrCtrl+Shift+N',
          click: openProfile
        },
        {
          label: pickLang('Sayfayı Markdown Olarak Kopyala', 'Copy Page as Markdown'),
          click: async () => {
            const contents = getActiveViewWebContents()
            if (!contents || contents.isDestroyed()) return
            const res = await clipPageToClipboard(contents)
            new Notification({
              title: 'Nitorel Surf',
              body: res.ok
                ? pickLang(
                    'Sayfa Markdown olarak panoya kopyalandı.',
                    'Page copied to clipboard as Markdown.'
                  )
                : res.warning ||
                  pickLang(
                    'Sayfa Markdown olarak kopyalanamadı.',
                    'Could not copy page as Markdown.'
                  ),
              silent: true
            }).show()
          }
        },
        {
          label: pickLang('Nitorel ayarları (Marks, .md)', 'Nitorel Settings (Marks, .md)'),
          click: () => createSettingsWindow('nitorel')
        },
        {
          label: pickLang('Nitorel ile giriş yap (senkron)', 'Sign in with Nitorel (Sync)'),
          click: async () => {
            try {
              const account = await signIn(getMainWindow() ?? undefined)
              new Notification({
                title: 'Nitorel',
                body: account.signedIn
                  ? pickLang(`Giriş yapıldı: ${account.email}`, `Signed in: ${account.email}`)
                  : pickLang('Giriş yapılamadı.', 'Sign-in failed.'),
                silent: true
              }).show()
            } catch (err) {
              if (String(err).includes('cancelled')) return
              new Notification({
                title: 'Nitorel',
                body: pickLang(`Giriş yapılamadı: ${err}`, `Sign-in failed: ${err}`),
                silent: true
              }).show()
            }
          }
        },
        {
          label: pickLang('Nitorel hesabından çıkış yap', 'Sign out of Nitorel Account'),
          click: async () => {
            const account = await getAccount()
            if (!account.signedIn) return
            await signOut()
            new Notification({
              title: 'Nitorel',
              body: pickLang('Surf hesaptan çıkış yaptı.', 'Surf signed out of your account.'),
              silent: true
            }).show()
          }
        },
        {
          label: pickLang('Oturumu kontrol et', 'Check Session'),
          click: async () => {
            let body: string
            let signedOut = false
            try {
              const account = await getNitorelAccount()
              signedOut = !account
              body = account
                ? pickLang(
                    `Bağlı: ${account.email || account.id}`,
                    `Connected: ${account.email || account.id}`
                  )
                : pickLang(
                    "Oturum yok: Profil'den giriş yap.",
                    'Not signed in: sign in via Profile.'
                  )
            } catch (error) {
              log.error('Nitorel session check failed', error)
              body = pickLang(
                `Oturum kontrol edilemedi: ${error instanceof Error ? error.message : String(error)}`,
                `Could not check session: ${error instanceof Error ? error.message : String(error)}`
              )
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
    const adblockerEnabled = getUserConfig().settings.adblockerEnabled ?? false
    return {
      label: pickLang('Araçlar', 'Tools'),
      submenu: [
        {
          id: 'autofillPassword',
          label: pickLang('Şifre Doldur (Kasa)', 'Autofill Password (Vault)'),
          accelerator: 'CmdOrCtrl+Shift+L',
          click: () => void triggerAutofillForActiveTab()
        },
        {
          id: 'managePasswords',
          label: pickLang(
            'Şifre Kasası ve Tarayıcı Geçişi…',
            'Password Vault & Browser Migration…'
          ),
          click: () => createSettingsWindow('passwords')
        },
        { type: 'separator' },
        {
          label: pickLang('Eklentiler (Deneysel)', 'Extensions (Experimental)'),
          submenu: [
            {
              label: pickLang('Eklenti laboratuvarını aç', 'Open Extension Lab'),
              click: () => openExtensionLab()
            },
            {
              label: pickLang('Klasörden yükle…', 'Load from folder…'),
              click: () => {
                const win = getMainWindow()
                if (win) void installLabExtension(win)
              }
            },
            {
              label: pickLang('Yüklü eklentiler / kaldır…', 'Installed extensions / remove…'),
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
          label: adblockerEnabled
            ? pickLang('Reklam Engelleyiciyi Kapat', 'Disable Adblocker')
            : pickLang('Reklam Engelleyiciyi Aç', 'Enable Adblocker'),
          click: () => toggleAdblocker('persist:horizon')
        },
        { type: 'separator' },
        {
          label: pickLang('Uygulamayı Yenile', 'Reload App'),
          role: 'reload',
          accelerator: 'CmdOrCtrl+Alt+R'
        },
        {
          label: pickLang('Uygulamayı Zorla Yenile', 'Force Reload App'),
          role: 'forceReload',
          accelerator: 'CmdOrCtrl+Alt+Shift+R'
        },
        {
          label: pickLang('Nitorel Surf Geliştirici Araçları', 'Nitorel Surf Developer Tools'),
          accelerator: isMac() ? 'Cmd+Shift+I' : 'Option+Shift+I',
          role: 'toggleDevTools'
        }
      ]
    }
  }

  private getWindowMenu(): MenuConfig {
    return {
      label: pickLang('Pencere', 'Window'),
      submenu: [
        { label: pickLang('Simge Durumuna Küçült', 'Minimize'), role: 'minimize' },
        { label: pickLang('Yakınlaştır', 'Zoom'), role: 'zoom' },
        ...(isMac()
          ? ([
              { type: 'separator' },
              { label: pickLang('Tümünü Öne Getir', 'Bring All to Front'), role: 'front' },
              { type: 'separator' },
              { label: pickLang('Pencere', 'Window'), role: 'window' }
            ] as MenuConfig[])
          : [{ label: pickLang('Kapat', 'Close'), role: 'close' as const }])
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
