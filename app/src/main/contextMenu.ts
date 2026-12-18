import contextMenu from 'electron-context-menu'
import { ipcSenders } from './ipcHandlers'
import { getCachedSpaces } from './spaces'
import { type MenuItemConstructorOptions } from 'electron'
import { SpaceBasicData } from '@deta/services/ipc'
import { conditionalArrayItem } from '@deta/utils/data'
import {
  NITOREL_PROFILE,
  notifyResult,
  saveToMarks,
  selectionNote,
  sendToDump
} from './nitorelBridge'
import { clipToMarks, notifyClip } from './nitorelClipper'
import { captureAndSaveSelectionHighlight } from './webHighlightsStore'
import { translateSelectionOnWebContents } from './translateSelection'
import { summarizeWebContents } from './pageSummarizer'
import { saveActivePageToReadingList } from './readingListStore'

const openNitorelProfile = () => ipcSenders.openURL(NITOREL_PROFILE, true)

const createSpaceAction = (space: SpaceBasicData, handler: () => void) => {
  return {
    label: space.name,
    click: handler
  } as Electron.MenuItemConstructorOptions
}

const createSpaceActions = (
  pinnedSpaces: SpaceBasicData[],
  unpinnedSpaces: SpaceBasicData[],
  handler: (space: SpaceBasicData) => void
) => {
  return [
    ...pinnedSpaces.map((space) => createSpaceAction(space, () => handler(space))),
    ...conditionalArrayItem<Electron.MenuItemConstructorOptions>(pinnedSpaces.length > 0, {
      type: 'separator'
    }),
    {
      label: 'Diğer Defterler',
      submenu: unpinnedSpaces.map((space) => createSpaceAction(space, () => handler(space)))
    }
  ]
}

export function setupContextMenu(window: Electron.WebContents, options: contextMenu.Options = {}) {
  const defaultOpts: contextMenu.Options = {
    showSearchWithGoogle: false,
    showSaveImage: true,
    showSaveVideo: true,
    showCopyImage: true,
    showCopyImageAddress: true,
    showCopyLink: false,
    showCopyVideoAddress: true,
    showInspectElement: true,
    labels: {
      cut: 'Kes',
      copy: 'Kopyala',
      paste: 'Yapıştır',
      selectAll: 'Tümünü Seç',
      saveImage: 'Görseli Kaydet',
      saveImageAs: 'Görseli Farklı Kaydet…',
      saveVideo: 'Videoyu Kaydet',
      saveVideoAs: 'Videoyu Farklı Kaydet…',
      copyLink: 'Bağlantıyı Kopyala',
      saveLinkAs: 'Bağlantıyı Farklı Kaydet…',
      copyImage: 'Görseli Kopyala',
      copyImageAddress: 'Görsel Adresini Kopyala',
      copyVideoAddress: 'Video Adresini Kopyala',
      inspect: 'Öğeyi İncele',
      services: 'Servisler',
      searchWithGoogle: 'Google’da Ara',
      lookUpSelection: '“{selection}” Ara',
      learnSpelling: 'Yazımı Öğren'
    },
    prepend: (defaultActions, parameters) => {
      const spaces = getCachedSpaces()

      let saveToSpaceItems: MenuItemConstructorOptions[] = []

      const pinnedSpaces = spaces.filter((space) => space.pinned)
      const unpinnedSpaces = spaces.filter((space) => !space.pinned && !space.linked)

      if (pinnedSpaces.length > 0) {
        saveToSpaceItems = createSpaceActions(pinnedSpaces, unpinnedSpaces, (space) => {
          ipcSenders.saveLink(parameters.linkURL, space.id)
        })
      } else {
        saveToSpaceItems = spaces.map((space) =>
          createSpaceAction(space, () => {
            ipcSenders.saveLink(parameters.linkURL, space.id)
          })
        )
      }

      const pageURL = window.getURL()
      const isWebPage = /^https?:\/\//i.test(pageURL)
      const selection = parameters.selectionText.trim()

      const nitorelItems: MenuItemConstructorOptions[] = [
        {
          label: "Seçimi Nitorel Dump'a gönder",
          visible: selection.length > 0,
          click: async () => {
            const note = selectionNote(selection, window.getTitle(), pageURL)
            notifyResult('Dump', await sendToDump(note), openNitorelProfile)
          }
        },
        {
          label: "Bağlantıyı Nitorel Marks'a kaydet",
          visible: /^https?:\/\//i.test(parameters.linkURL),
          click: async () => {
            const text = parameters.linkText?.trim() ?? ''
            notifyResult('Marks', await saveToMarks(parameters.linkURL, text), openNitorelProfile)
          }
        },
        {
          label: "Sayfayı Marks'a ekle (.md)",
          visible: isWebPage && parameters.linkURL.length === 0,
          click: async () => {
            notifyClip(await clipToMarks(window))
          }
        },
        {
          label: 'Sayfada Kalıcı Vurgula',
          visible: isWebPage && selection.length > 0,
          click: async () => {
            await captureAndSaveSelectionHighlight(window, selection)
          }
        },
        {
          label: "Seçili Metni Türkçe'ye Çevir",
          visible: selection.length > 0,
          click: async () => {
            await translateSelectionOnWebContents(window, selection, 'tr')
          }
        },
        {
          label: 'Seçimi Özetle (AI)',
          visible: isWebPage && selection.length >= 60,
          click: async () => {
            await summarizeWebContents(window, selection)
          }
        },
        {
          label: 'Sayfayı Özetle (AI)',
          visible: isWebPage && parameters.linkURL.length === 0,
          click: async () => {
            await summarizeWebContents(window)
          }
        },
        {
          label: 'Çevrimdışı Okuma Listesine Ekle',
          visible: isWebPage && parameters.linkURL.length === 0,
          click: async () => {
            await saveActivePageToReadingList(window)
          }
        }
      ]

      return [
        ...nitorelItems,
        defaultActions.separator(),
        {
          label: 'Glance ile Önizle (Alt+Tık)',
          visible: /^https?:\/\//i.test(parameters.linkURL),
          click: () => {
            ipcSenders.openGlance(parameters.linkURL)
          }
        },
        {
          label: 'Yeni Sekmede Aç',
          visible: parameters.linkURL.length > 0,
          click: () => {
            ipcSenders.openURL(parameters.linkURL, false)
          }
        },
        {
          label: 'Kenar Çubuğunda Aç',
          visible: parameters.linkURL.length > 0,
          click: () => {
            const webContentsId = window.id

            ipcSenders.newWindowRequest({
              url: parameters.linkURL,
              disposition: 'new-window',
              webContentsId: webContentsId,
              source: 'context-menu'
            })
          }
        },
        defaultActions.separator(),
        {
          label: 'Bağlantıyı Kaydet',
          visible: parameters.linkURL.length > 0,
          click: () => {
            ipcSenders.saveLink(parameters.linkURL)
          }
        },
        {
          label: 'Bağlantıyı Deftere Kaydet',
          visible: parameters.linkURL.length > 0,
          submenu: saveToSpaceItems
        },
        defaultActions.copyLink({}),
        defaultActions.separator(),
        {
          label: '“{selection}” için Google’da Ara',
          visible: parameters.selectionText.trim().length > 0,
          click: () => {
            ipcSenders.openURL(
              `https://google.com/search?q=${encodeURIComponent(parameters.selectionText)}`,
              true
            )
          }
        },
        {
          label: '“{selection}” için Perplexity’de Ara',
          visible: parameters.selectionText.trim().length > 0,
          click: () => {
            ipcSenders.openURL(
              `https://www.perplexity.ai/?q=${encodeURIComponent(parameters.selectionText)}`,
              true
            )
          }
        }
      ]
    }
  }

  const opts = Object.assign(defaultOpts, { window }, options)
  return contextMenu(opts)
}

export function attachContextMenu(window: Electron.WebContents) {
  return setupContextMenu(window)
}
