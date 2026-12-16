import type { WebContents } from 'electron'
import { readLocalDocument } from './localDocumentAccess'
import { decodeDocument } from './localDocumentContent'
import type { LocalDocumentIsolation } from './localDocumentIsolation'

export async function openIsolatedHtml(
  contents: WebContents,
  filePath: string,
  isolation: LocalDocumentIsolation
): Promise<void> {
  if (isolation.mode !== 'html' || contents.session !== isolation.session)
    throw new Error('Invalid HTML document session')

  const payload = await readLocalDocument(filePath)
  if (payload.kind !== 'html' || contents.isDestroyed()) throw new Error('Invalid HTML document')

  // The private protocol serves the original HTML with a response-level CSP.
  // Document bytes never enter the URL, navigation history or browser logs.
  isolation.setHtml(decodeDocument(payload.data))
  await contents.loadURL(isolation.entryUrl)
}
