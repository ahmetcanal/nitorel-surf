import { dialog, type BrowserWindow } from 'electron'
import { pickLang } from '@deta/utils/i18n'
import { LOCAL_DOCUMENT_FORMATS, LOCAL_DOCUMENT_EXTENSIONS } from './localDocumentFormats'

export async function pickLocalDocuments(window: BrowserWindow): Promise<string[]> {
  const result = await dialog.showOpenDialog(window, {
    title: pickLang('Yerel belge aç', 'Open local document'),
    properties: ['openFile', 'multiSelections'],
    filters: [
      {
        name: pickLang('Desteklenen belgeler', 'Supported documents'),
        extensions: [...LOCAL_DOCUMENT_EXTENSIONS]
      },
      ...Object.entries(LOCAL_DOCUMENT_FORMATS).map(([kind, extensions]) => ({
        name: kind.toUpperCase(),
        extensions: [...extensions]
      }))
    ]
  })

  return result.canceled ? [] : result.filePaths
}
