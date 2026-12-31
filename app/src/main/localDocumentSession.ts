import { ipcMain, type WebContents } from 'electron'
import { getAppLanguage, type AppLanguage } from '../shared/lang.mjs'
import { readLocalDocument } from './localDocumentAccess'
import { readDocumentArchive } from './localDocumentArchive'
import type { LocalDocumentIsolation } from './localDocumentIsolation'

type DocumentPayload = Awaited<ReturnType<typeof readLocalDocument>> & {
  archive?: Map<string, Uint8Array>
  renderedMarkdown?: string
  appLanguage?: AppLanguage
}

const documents = new WeakMap<
  WebContents,
  {
    payload: DocumentPayload
    isolation: LocalDocumentIsolation
  }
>()

export function releaseLocalDocument(contents: WebContents): void {
  documents.delete(contents)
}

let registered = false

export function registerLocalDocumentIPC(): void {
  if (registered) return

  ipcMain.handle('local-document:load', (event) => {
    const sender = event.sender
    const frame = event.senderFrame

    if (!frame || frame !== sender.mainFrame) {
      throw new Error('Unauthorized document frame')
    }

    const binding = documents.get(sender)
    if (
      !binding ||
      !binding.isolation.isActive() ||
      sender.isDestroyed() ||
      sender.session !== binding.isolation.session ||
      frame.url !== binding.isolation.entryUrl
    ) {
      throw new Error('Unauthorized document access')
    }

    // Keep the binding only for this native viewer so reload continues to work.
    return { ...binding.payload, appLanguage: getAppLanguage() }
  })

  registered = true
}

export async function bindLocalDocument(
  contents: WebContents,
  filePath: string,
  isolation: LocalDocumentIsolation,
  renderMarkdown: (source: string) => string
): Promise<void> {
  if (isolation.mode !== 'viewer' || contents.session !== isolation.session)
    throw new Error('Invalid document viewer session')
  registerLocalDocumentIPC()

  const payload: DocumentPayload = await readLocalDocument(filePath)

  if (payload.kind === 'html') throw new Error('HTML requires its own renderer')

  if (payload.kind === 'office' || payload.kind === 'spreadsheet' || payload.kind === 'book') {
    payload.archive = await readDocumentArchive(payload.data)
  }

  if (payload.kind === 'markdown') {
    payload.renderedMarkdown = renderMarkdown(new TextDecoder().decode(payload.data))
  }

  if (contents.isDestroyed() || !isolation.isActive()) {
    throw new Error('Document viewer closed')
  }

  documents.set(contents, { payload, isolation })

  const cleanup = () => releaseLocalDocument(contents)
  contents.once('destroyed', cleanup)
  contents.once('render-process-gone', cleanup)
}
