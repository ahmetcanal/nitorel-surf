import { ipcMain, type WebContents } from 'electron'
import { readLocalDocument } from './localDocumentAccess'
import { readDocumentArchive } from './localDocumentArchive'

type DocumentPayload = Awaited<ReturnType<typeof readLocalDocument>> & {
  archive?: Map<string, Uint8Array>
  renderedMarkdown?: string
}

const documents = new Map<number, DocumentPayload>()

let registered = false

export function registerLocalDocumentIPC() {
  if (registered) return

  ipcMain.handle('local-document:load', (event) => {
    const sender = event.sender
    const frame = event.senderFrame

    if (!frame || frame !== sender.mainFrame) {
      throw new Error('Unauthorized document frame')
    }

    const payload = documents.get(sender.id)

    if (!payload) {
      throw new Error('Unauthorized document access')
    }

    // Tek kullanımlık belge aktarımı.
    documents.delete(sender.id)

    return payload
  })

  registered = true
}

export async function bindLocalDocument(
  contents: WebContents,
  filePath: string,
  renderMarkdown: (source: string) => string
) {
  registerLocalDocumentIPC()

  const payload: DocumentPayload = await readLocalDocument(filePath)

  if (payload.kind === 'office' || payload.kind === 'spreadsheet' || payload.kind === 'book') {
    payload.archive = await readDocumentArchive(payload.data)
  }

  if (payload.kind === 'markdown') {
    payload.renderedMarkdown = renderMarkdown(new TextDecoder().decode(payload.data))
  }

  if (contents.isDestroyed()) {
    throw new Error('Document viewer closed')
  }

  documents.set(contents.id, payload)

  const cleanup = () => {
    documents.delete(contents.id)
  }

  contents.once('destroyed', cleanup)
  contents.once('render-process-gone', cleanup)

  contents.setWindowOpenHandler(() => ({
    action: 'deny'
  }))

  contents.on('will-navigate', (event) => {
    event.preventDefault()
  })

  contents.on('will-redirect', (event) => {
    event.preventDefault()
  })

  contents.on('will-attach-webview', (event) => {
    event.preventDefault()
  })
}
