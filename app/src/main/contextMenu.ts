import { ipcMain } from 'electron'
import {
  readClipboardLocationText,
  readClipboardText,
  writeClipboardLink,
  writeClipboardText
} from './clipboard'
import { isCoreDocument, isTopFrame } from './ipcSenderPolicy'
import { ipcSenders } from './ipcHandlers'
import { getCachedSpaces } from './spaces'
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
import {
  buildChromeEditMenu,
  buildIsolatedPageMenu,
  buildLocalDocumentMenu,
  buildPageMenu,
  isWebUrl,
  marksResearchUrl
} from './pageMenuPolicy'
import { showPageMenu } from './pageMenu'
import { useLogScope } from '@deta/utils'
import { getAppLanguage, pickLang } from '@deta/utils/i18n'
import { formatCitation, type CitationStyle } from '../shared/citationFormat'

const log = useLogScope('ContextMenu')

let addressBarEditingWebContentsId: number | null = null
let addressBarEditingIpcReady = false

function ensureAddressBarEditingIpc(): void {
  if (addressBarEditingIpcReady) return
  addressBarEditingIpcReady = true
  ipcMain.on('location-bar:editing', (event, editing: unknown) => {
    if (
      !event.senderFrame ||
      !isTopFrame(event.senderFrame, event.sender.mainFrame) ||
      !isCoreDocument(event.senderFrame.url)
    ) {
      return
    }
    if (editing === true) {
      addressBarEditingWebContentsId = event.sender.id
    } else if (addressBarEditingWebContentsId === event.sender.id) {
      addressBarEditingWebContentsId = null
    }
  })
}

export function pasteAndGoLabelForClipboard(raw: string): string | undefined {
  const cleaned = raw.trim().replace(/[\r\n]+/g, ' ')
  if (!cleaned) return undefined
  const looksLikeUrl =
    /^https?:\/\//i.test(cleaned) ||
    (!/\s/.test(cleaned) && /^[^\s]+\.[a-z]{2,}(?:\/|$)/i.test(cleaned))
  return looksLikeUrl
    ? pickLang('Yapıştır ve git', 'Paste and go')
    : pickLang('Yapıştır ve ara', 'Paste and search')
}

const openNitorelProfile = () => ipcSenders.openURL(NITOREL_PROFILE, true)

async function runAction(
  contents: Electron.WebContents,
  params: Electron.ContextMenuParams,
  id: string
): Promise<void> {
  const selection = params.selectionText.trim()
  const { linkURL, srcURL } = params

  if (id.startsWith('suggestion:')) {
    const word = params.dictionarySuggestions[Number(id.slice('suggestion:'.length))]
    if (word) contents.replaceMisspelling(word)
    return
  }
  if (id.startsWith('save-link-to:')) {
    ipcSenders.saveLink(linkURL, id.slice('save-link-to:'.length))
    return
  }

  switch (id) {
    case 'learn-spelling':
      contents.session.addWordToSpellCheckerDictionary(params.misspelledWord)
      return
    case 'undo':
      return contents.undo()
    case 'redo':
      return contents.redo()
    case 'cut':
      return contents.cut()
    case 'copy':
      contents.copy()
      // On Wayland/Windows focus transitions right after closing a menu, Electron's
      // webContents.copy() can race on plain editable inputs. Electron already clears
      // selectionText for password fields, so falling back here never leaks passwords.
      if (
        params.isEditable &&
        params.selectionText &&
        (await readClipboardText()) !== params.selectionText
      ) {
        await writeClipboardText(params.selectionText)
      }
      return
    case 'paste':
      return contents.paste()
    case 'delete':
      return contents.delete()
    case 'select-all':
      return contents.selectAll()
    case 'selection-to-dump': {
      const note = selectionNote(selection, contents.getTitle(), contents.getURL())
      notifyResult('Dump', await sendToDump(note), openNitorelProfile)
      return
    }
    case 'highlight':
      await captureAndSaveSelectionHighlight(contents, selection)
      return
    case 'copy-citation:apa':
    case 'copy-citation:bibtex':
    case 'copy-citation:footnote': {
      const style = id.split(':')[1] as CitationStyle
      const formatted = formatCitation(style, {
        title: contents.getTitle(),
        url: contents.getURL(),
        quote: selection || undefined,
        lang: getAppLanguage()
      })
      await writeClipboardText(formatted)
      return
    }
    case 'translate':
      await translateSelectionOnWebContents(contents, selection, 'tr')
      return
    case 'summarize-selection':
      await summarizeWebContents(contents, selection)
      return
    case 'search-google':
      ipcSenders.openURL(`https://google.com/search?q=${encodeURIComponent(selection)}`, true)
      return
    case 'search-perplexity':
      ipcSenders.openURL(`https://www.perplexity.ai/?q=${encodeURIComponent(selection)}`, true)
      return
    case 'selection-to-research':
      ipcSenders.openURL(marksResearchUrl(selection), true)
      return
    case 'look-up':
      return contents.showDefinitionForSelection()
    case 'open-link':
      ipcSenders.openURL(linkURL, false)
      return
    case 'open-link-sidebar':
      ipcSenders.newWindowRequest({
        url: linkURL,
        disposition: 'new-window',
        webContentsId: contents.id,
        source: 'context-menu'
      })
      return
    case 'glance':
      ipcSenders.openGlance(linkURL)
      return
    case 'copy-link':
      await writeClipboardLink(params.linkText, linkURL)
      return
    case 'link-to-marks':
      notifyResult(
        'Marks',
        await saveToMarks(linkURL, params.linkText?.trim() ?? ''),
        openNitorelProfile
      )
      return
    case 'save-link':
      ipcSenders.saveLink(linkURL)
      return
    case 'copy-image':
      return contents.copyImageAt(params.x, params.y)
    case 'copy-media-address':
      await writeClipboardLink(srcURL, srcURL)
      return
    case 'save-media':
      return contents.session.downloadURL(srcURL)
    case 'page-to-marks':
      notifyClip(await clipToMarks(contents))
      return
    case 'reading-list':
      await saveActivePageToReadingList(contents)
      return
    case 'summarize-page':
      await summarizeWebContents(contents)
      return
    case 'back':
      return contents.navigationHistory.goBack()
    case 'forward':
      return contents.navigationHistory.goForward()
    case 'reload':
      return contents.reload()
    case 'inspect':
      contents.inspectElement(params.x, params.y)
      if (contents.isDevToolsOpened()) contents.devToolsWebContents?.focus()
      return
    default:
      log.warn('unknown page menu action', id)
  }
}

export function attachContextMenu(contents: Electron.WebContents): void {
  contents.on('context-menu', (_event, params) => {
    const entries = buildPageMenu({
      isWebPage: isWebUrl(contents.getURL()),
      isEditable: params.isEditable,
      selection: params.selectionText,
      linkURL: params.linkURL,
      mediaType: params.mediaType,
      misspelledWord: params.misspelledWord,
      suggestions: params.dictionarySuggestions,
      canCut: params.editFlags.canCut,
      canCopy: params.editFlags.canCopy,
      canPaste: params.editFlags.canPaste,
      canGoBack: contents.navigationHistory.canGoBack(),
      canGoForward: contents.navigationHistory.canGoForward(),
      canLookUp: process.platform === 'darwin',
      spaces: getCachedSpaces()
    })
    void showPageMenu(contents, { x: params.x, y: params.y }, entries, (id) => {
      if (contents.isDestroyed()) return
      runAction(contents, params, id).catch((error) => {
        log.error(`page menu action ${id} failed`, error)
      })
    })
  })
}

export function attachChromeContextMenu(contents: Electron.WebContents): void {
  ensureAddressBarEditingIpc()
  const showMenu = async (params: Electron.ContextMenuParams) => {
    const clipText =
      params.isEditable && addressBarEditingWebContentsId === contents.id
        ? await readClipboardLocationText()
        : ''
    if (contents.isDestroyed()) return
    const pasteAndGoLabel = clipText ? pasteAndGoLabelForClipboard(clipText) : undefined
    const entries = buildChromeEditMenu({
      isEditable: params.isEditable,
      selection: params.selectionText,
      misspelledWord: params.misspelledWord,
      suggestions: params.dictionarySuggestions,
      canUndo: params.editFlags.canUndo,
      canRedo: params.editFlags.canRedo,
      canCut: params.editFlags.canCut,
      canCopy: params.editFlags.canCopy,
      canPaste: params.editFlags.canPaste,
      canDelete: params.editFlags.canDelete,
      canSelectAll: params.editFlags.canSelectAll,
      ...(pasteAndGoLabel ? { pasteAndGoLabel } : {})
    })
    if (entries.length === 0) return
    void showPageMenu(contents, { x: params.x, y: params.y }, entries, (id) => {
      if (contents.isDestroyed()) return
      if (id === 'paste-and-go' && clipText) {
        contents.send('location-bar:paste-and-go', clipText)
        return
      }
      runAction(contents, params, id).catch((error) => {
        log.error(`chrome menu action ${id} failed`, error)
      })
    })
  }
  contents.on('context-menu', (_event, params) => void showMenu(params))
}

export function attachIsolatedContextMenu(
  contents: Electron.WebContents,
  opts?: { openLink?: (url: string) => void }
): void {
  contents.on('context-menu', (_event, params) => {
    const entries = buildIsolatedPageMenu({
      isWebPage: isWebUrl(contents.getURL()),
      isEditable: params.isEditable,
      selection: params.selectionText,
      linkURL: params.linkURL,
      mediaType: params.mediaType,
      misspelledWord: params.misspelledWord,
      suggestions: params.dictionarySuggestions,
      canUndo: params.editFlags.canUndo,
      canRedo: params.editFlags.canRedo,
      canCut: params.editFlags.canCut,
      canCopy: params.editFlags.canCopy,
      canPaste: params.editFlags.canPaste,
      canDelete: params.editFlags.canDelete,
      canSelectAll: params.editFlags.canSelectAll,
      canGoBack: contents.navigationHistory.canGoBack(),
      canGoForward: contents.navigationHistory.canGoForward(),
      canOpenLink: typeof opts?.openLink === 'function'
    })
    if (entries.length === 0) return
    void showPageMenu(contents, { x: params.x, y: params.y }, entries, (id) => {
      if (contents.isDestroyed()) return
      if (id === 'open-link' && opts?.openLink && params.linkURL) {
        opts.openLink(params.linkURL)
        return
      }
      runAction(contents, params, id).catch((error) => {
        log.error(`isolated menu action ${id} failed`, error)
      })
    })
  })
}

export function attachLocalDocumentContextMenu(contents: Electron.WebContents): void {
  contents.on('context-menu', (_event, params) => {
    const entries = buildLocalDocumentMenu({
      selection: params.selectionText,
      canCopy: params.editFlags.canCopy
    })
    if (entries.length === 0) return
    void showPageMenu(contents, { x: params.x, y: params.y }, entries, (id) => {
      if (contents.isDestroyed()) return
      runAction(contents, params, id).catch((error) => {
        log.error(`local document menu action ${id} failed`, error)
      })
    })
  })
}
