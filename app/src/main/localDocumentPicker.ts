import { dialog, type BrowserWindow } from 'electron'
import { LOCAL_DOCUMENT_FORMATS, LOCAL_DOCUMENT_EXTENSIONS } from './localDocumentFormats'

export async function pickLocalDocuments(window: BrowserWindow): Promise<string[]> {
  const result = await dialog.showOpenDialog(window, {
    title: 'Yerel belge aç',
    properties: ['openFile', 'multiSelections'],
    filters: [
      {
        name: 'Desteklenen belgeler',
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
