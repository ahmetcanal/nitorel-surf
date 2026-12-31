import { ipcRenderer as documentIPC, webUtils as documentWebUtils } from 'electron'

import { ipcRenderer } from 'electron'
import { initRendererAppLanguage, pickLang, setAppLanguage } from '@deta/utils/i18n'
import type {
  WebAppExtractor,
  DetectedResource,
  WebAppExtractorActions,
  WebServiceActionInputs
} from '@deta/web-parser'
import { WebParser } from '@deta/web-parser'
import type { DetectedWebApp, ResourceDataPDF } from '@deta/types'
import {
  DragTypeNames,
  FORCED_DARK_CHANNEL,
  FORCED_DARK_CSS,
  SITE_STYLE_CHANNEL,
  customizationOrigin,
  forcedDarkStateForDocument,
  siteCssForDocument
} from '@deta/types'
import {
  WebViewReceiveEvents,
  WebViewSendEvents,
  WebViewEventReceiveNames,
  WebViewEventSendNames,
  ResourceTypes,
  WebViewGestureRequiredEventNames
} from '@deta/types'

// import CommentIndicator from './components/CommentIndicator.svelte'
import { type ResourceArticle, type Resource } from '@deta/services/resources'
import { indexCitationTexts } from './helpers/citationIndex'
import { observeFormActivity } from './helpers/formActivity'
import { shouldOpenArticleLinkInGlance } from '../../../packages/services/src/lib/browser/glanceLinkPolicy'
import { highlightVerifiedWebQuote, observeWebSelection } from './helpers/selectionCapture'
import { initPasswordAutofillPreload } from './helpers/passwordAutofill'

// Lightweight local helpers avoid pulling @deta/utils/formatting (unified/rehype/remark/parse5,
// >1.2 MB) into the preload bundle that executes in every web tab and every iframe.
function isInternalViewerURL(url: string, entryPoint: string): boolean {
  return Boolean(entryPoint && url.startsWith(entryPoint))
}

function normalizeURL(url: string): string {
  return url.replace(/^www\./i, '').toLowerCase()
}

function simpleHtmlToMarkdown(html: string): string {
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const walk = (node: Node): string => {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
      if (node.nodeType !== Node.ELEMENT_NODE) return ''
      const el = node as HTMLElement
      const tag = el.tagName.toLowerCase()
      const inner = Array.from(el.childNodes).map(walk).join('')
      switch (tag) {
        case 'h1':
          return `# ${inner.trim()}\n\n`
        case 'h2':
          return `## ${inner.trim()}\n\n`
        case 'h3':
          return `### ${inner.trim()}\n\n`
        case 'h4':
        case 'h5':
        case 'h6':
          return `#### ${inner.trim()}\n\n`
        case 'strong':
        case 'b':
          return inner.trim() ? `**${inner.trim()}**` : ''
        case 'em':
        case 'i':
          return inner.trim() ? `*${inner.trim()}*` : ''
        case 'code':
          return inner ? `\`${inner}\`` : ''
        case 'pre':
          return `\`\`\`\n${inner.trim()}\n\`\`\`\n\n`
        case 'a': {
          const href = el.getAttribute('href') || ''
          return href ? `[${inner.trim() || href}](${href})` : inner
        }
        case 'li':
          return `- ${inner.trim()}\n`
        case 'br':
          return '\n'
        case 'p':
        case 'div':
        case 'blockquote':
          return inner.trim() ? `${tag === 'blockquote' ? '> ' : ''}${inner.trim()}\n\n` : ''
        default:
          return inner
      }
    }
    return walk(doc.body)
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  } catch {
    return html
  }
}

const PDFViewerEntryPoint =
  process.argv.find((arg) => arg.startsWith('--pdf-viewer-entry-point='))?.split('=')[1] || ''

let appParser: WebAppExtractor | null = null

// Private main-to-preload channels; no page-facing bridge and no executable source.
const SITE_STYLE_ATTR = 'data-nitorel-site-css'
const FORCED_DARK_STYLE_ATTR = 'data-nitorel-forced-dark'

if (process.isMainFrame) {
  ipcRenderer.on(SITE_STYLE_CHANNEL, (_event, payload: unknown) => {
    const existing = document.querySelector(`style[${SITE_STYLE_ATTR}]`)
    if (
      payload &&
      typeof payload === 'object' &&
      !Array.isArray(payload) &&
      (payload as { clear?: unknown }).clear === true
    ) {
      const origin = customizationOrigin(window.location.href)
      if (origin && (payload as { origin?: unknown }).origin === origin) {
        existing?.remove()
      }
      return
    }
    const css = siteCssForDocument(payload, window.location.href, process.isMainFrame)
    if (css === null) return
    const target = document.head || document.documentElement
    if (!target) return
    const style = existing ?? document.createElement('style')
    if (!existing) {
      style.setAttribute(SITE_STYLE_ATTR, '1')
      target.appendChild(style)
    }
    style.textContent = css
  })

  ipcRenderer.on(FORCED_DARK_CHANNEL, (_event, payload: unknown) => {
    const enabled = forcedDarkStateForDocument(payload, window.location.href, process.isMainFrame)
    if (enabled === null) return
    const existing = document.querySelector(`style[${FORCED_DARK_STYLE_ATTR}]`)
    if (!enabled) {
      existing?.remove()
      return
    }
    const target = document.head || document.documentElement
    if (!target) return
    const style = existing ?? document.createElement('style')
    if (!existing) {
      style.setAttribute(FORCED_DARK_STYLE_ATTR, '1')
      target.appendChild(style)
    }
    style.textContent = FORCED_DARK_CSS
  })
}

// disable console logs in production
if (!import.meta.env.DEV) {
  console.debug = console.log = console.warn = console.error = () => {}
}

interface PDFInfo {
  path: URL
  pathOverride?: URL
  isPDFPage: true
}

interface WebAppInfo {
  isPDFPage: false
  parser: WebAppExtractor
}

type AppDetectionResult = PDFInfo | WebAppInfo

function pdfViewerCheck(): PDFInfo | { isPDFPage: false } {
  const url = new URL(window.location.href)
  if (!isInternalViewerURL(url.href, PDFViewerEntryPoint)) {
    return { isPDFPage: false as const }
  }

  const params = new URLSearchParams(url.search)
  const path = params.get('path')
  if (!path) throw new Error('Missing path param')

  return {
    path: new URL(decodeURIComponent(path)),
    pathOverride: params.get('pathOverride')
      ? new URL(decodeURIComponent(params.get('pathOverride')!))
      : undefined,
    isPDFPage: true as const
  }
}

function runAppDetection(): AppDetectionResult | undefined {
  const webParser = new WebParser(window.location.href)
  const pdfCheck = pdfViewerCheck()

  console.debug('Running app detection on', window.location.href)

  if (pdfCheck.isPDFPage) {
    const appInfo: DetectedWebApp = {
      appId: pdfCheck.path.hostname,
      appName: pdfCheck.path.hostname,
      hostname: pdfCheck.path.hostname,
      canonicalUrl: pdfCheck.path.href,
      downloadUrl: pdfCheck.pathOverride?.href,
      resourceType: 'application/pdf',
      appResourceIdentifier: window.location.pathname,
      resourceNeedsPicking: false
    }

    console.debug('App detected:', appInfo)
    sendPageEvent(WebViewEventSendNames.DetectedApp, appInfo)
    return pdfCheck
  }

  const isSupported = webParser.isSupportedApp()
  console.debug('Is supported app', isSupported)

  if (isSupported) {
    appParser = webParser.createAppParser()
  } else {
    console.warn('No supported app found, using fallback parser')
    appParser = webParser.useFallbackParser(document)
  }

  if (!appParser) {
    console.error('No app parser found for', window.location.href)
    return undefined
  }

  const appInfo = appParser.getInfo()
  const rssFeedUrl = appParser.getRSSFeedUrl(document)
  if (rssFeedUrl) {
    appInfo.rssFeedUrl = rssFeedUrl
  }

  console.debug('App detected:', appInfo)
  sendPageEvent(WebViewEventSendNames.DetectedApp, appInfo)

  return { isPDFPage: false as const, parser: appParser }
}

function runResourceDetection(): void {
  const result = runAppDetection()
  if (!result) {
    console.error('No app parser found for', window.location.href)
    return
  }

  console.log('Running resource detection for', result)

  if (result.isPDFPage) {
    sendPageEvent(WebViewEventSendNames.DetectedResource, {
      type: ResourceTypes.PDF,
      data: {
        url: result.path.href,
        downloadURL: result.pathOverride?.href
      } as ResourceDataPDF
    } as DetectedResource)
    return
  }

  result.parser.extractResourceFromDocument(document).then((resource) => {
    console.debug('Resource', resource)
    console.debug('Sending detected-resource event')
    sendPageEvent(WebViewEventSendNames.DetectedResource, resource)
  })
}

function runServiceAction(id: string, inputs: WebServiceActionInputs) {
  const appParser = runAppDetection() as WebAppExtractorActions | undefined
  if (appParser) {
    console.debug('Running action', id, 'with input', inputs)
    appParser.runAction(document, id, inputs).then((resource) => {
      console.debug('Resource', resource)
      console.debug('Sending action-output event')
      sendPageEvent(WebViewEventSendNames.ActionOutput, { id, output: resource })
    })
  }
}

let citationHighlightStyle: HTMLStyleElement | null = null

function handleHighlightText(data: WebViewReceiveEvents[WebViewEventReceiveNames.HighlightText]) {
  console.debug('highlight webview text:', data)
  const texts = data.texts
  if (!texts || texts.length === 0) {
    return
  }

  if (!citationHighlightStyle?.isConnected) {
    citationHighlightStyle = document.createElement('style')
    citationHighlightStyle.textContent = `
      .citation-highlight {
        background-color: #E4D3FD;
        color: #2F2F59;
      }
    `
    document.head.appendChild(citationHighlightStyle)
  }

  // reset highlights
  const highlights = document.querySelectorAll('.citation-highlight') as NodeListOf<HTMLElement>
  console.debug('Removing existing highlights', highlights)
  highlights.forEach((highlight) => {
    highlight.classList.remove('citation-highlight')
    highlight.classList.remove('citation-to-scroll')
    highlight.style.backgroundColor = 'initial'
  })

  const citationIndex = indexCitationTexts(texts)
  const paragraphs = document.querySelectorAll('p')
  paragraphs.forEach((paragraph) => {
    const match = citationIndex.get(paragraph.textContent?.trim() ?? '')
    if (!match) return

    paragraph.classList.add('citation-highlight')
    if (match.scroll) paragraph.classList.add('citation-to-scroll')
    paragraph.style.backgroundColor = `rgba(228, 211, 253, ${match.strength})`
  })

  const toScroll = document.querySelectorAll('.citation-to-scroll')
  if (!toScroll || toScroll.length === 0) {
    console.error('No element found to scroll')
    return
  }
  toScroll[0].scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' })
}

function handleSeekToTimestamp(
  data: WebViewReceiveEvents[WebViewEventReceiveNames.SeekToTimestamp]
) {
  console.debug('Seeking to timestamp', data)
  const timestamp = data.timestamp
  const video = document.querySelector('video')
  if (!video) {
    console.error('No video element found')
    return
  }
  video.currentTime = timestamp
  video.play()
}

function handleGoToPDFPage(data: WebViewReceiveEvents[WebViewEventReceiveNames.GoToPDFPage]) {
  window.dispatchEvent(
    new CustomEvent('pdf-renderer-event', {
      detail: {
        type: WebViewEventReceiveNames.GoToPDFPage,
        data: {
          page: data.page,
          targetText: data.targetText
        }
      }
    })
  )
}

async function handleReuqestEnterPictureInPicture() {
  try {
    const videoEl = Array.from(document.getElementsByTagName('video'))
      .filter((e) => !e.paused && !e.muted)
      .at(0)
    if (!videoEl) {
      console.warn("Didn't find valid video for PiP!")
      return
    }

    await videoEl.requestPictureInPicture()

    // NOTE: These currently don't work properly in Electron/Chromium. Will impl as soon as they work.
    /*videoEl.addEventListener('enterpictureinpicture', (e: PictureInPictureEvent) => {})
    videoEl.addEventListener('leavepictureinpicture', async (e: PictureInPictureEvent) => {
      await document.exitPictureInPicture()
      // Video left Picture-in-Picture.
      // User may have played a Picture-in-Picture video from a different page.
      // const was_playing = !vid.paused;
      setTimeout(() => {
        if (!videoEl.paused) {
          console.log('came Back to Tab')
        } else if (videoEl) {
          console.log('clicked the close button')
        } else {
          console.log('was already paused, no way to know')
        }
      }, 0)
    })
    navigator.mediaSession.setActionHandler('play', function () {})
    navigator.mediaSession.setActionHandler('pause', function () {})*/
  } catch (e) {
    console.error('Could not use pip: ', e)
  }
}
async function handleReuqestExitPictureInPicture() {
  if (!document.pictureInPictureElement) return
  try {
    await document.exitPictureInPicture()
  } catch (e) {
    console.error('Could not exit pip: ', e)
  }
}

function isSurfResourceDrag(e: DragEvent): boolean {
  return Boolean(e.dataTransfer?.types?.includes(DragTypeNames.SURF_RESOURCE_ID))
}

function isFileDrag(e: DragEvent): boolean {
  return Boolean(e.dataTransfer?.types?.includes('Files'))
}

const createDragEventCopy = (e: DragEvent) => ({
  ...e, // this exists to make TypeScript happy
  clientX: e.clientX,
  clientY: e.clientY,
  pageX: e.pageX,
  pageY: e.pageY,
  screenX: e.screenX,
  screenY: e.screenY,
  altKey: e.altKey,
  ctrlKey: e.ctrlKey,
  metaKey: e.metaKey,
  shiftKey: e.shiftKey
})

interface DragMetadata {
  token: string
  resource: Resource
}

let dragDepth = 0
let isDropping = false
let _dragMetadatas: { [resourceId: string]: DragMetadata } = {}

ipcRenderer.on('set-drag-metadata', (_, data: string) => {
  try {
    const metadata = JSON.parse(data) as DragMetadata
    _dragMetadatas[metadata.resource.id] = metadata
  } catch (error) {
    console.error('error parsing drag metadata:', error)
  }
})

const getDragMetadata = async (resourceId: string): Promise<DragMetadata | null> => {
  for (let i = 0; i < 5; i++) {
    if (resourceId in _dragMetadatas) {
      const metadata = _dragMetadatas[resourceId]
      delete _dragMetadatas[resourceId]
      return metadata
    }
    if (i < 4) await new Promise((resolve) => setTimeout(resolve, 5))
  }
  return null
}

const LOCAL_DOCUMENT_FILE_RE =
  /\.(html?|pdf|md|markdown|txt|log|png|jpe?g|webp|svg|gif|json|xml|ya?ml|csv|tsv|epub|docx|odt|xlsx|ods)$/i

function extractDroppedLocalDocumentPaths(event: DragEvent): string[] {
  if (!process.isMainFrame || !event.isTrusted) return []

  return Array.from(event.dataTransfer?.files ?? [])
    .filter((file) => LOCAL_DOCUMENT_FILE_RE.test(file.name))
    .map((file) => documentWebUtils.getPathForFile(file))
    .filter(Boolean)
    .slice(0, 32)
}

function isNativeFileDropTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement && target.type === 'file'
}

async function handleSurfResourceDrop(e: DragEvent) {
  if (isDropping || !isSurfResourceDrag(e)) return
  const resourceId = e.dataTransfer?.getData(DragTypeNames.SURF_RESOURCE_ID)
  if (!resourceId) return

  isDropping = true

  try {
    e.preventDefault()
    e.stopImmediatePropagation()
    e.dataTransfer!.effectAllowed = 'all'
    e.dataTransfer!.dropEffect = 'move'

    sendPageEvent(WebViewEventSendNames.Drop, {
      ...createDragEventCopy(e),
      dataTransfer: e.dataTransfer
    })

    const metadata = await getDragMetadata(resourceId)
    if (!metadata) return

    const { token, resource } = metadata
    const newDataTransfer = await createNewDataTransfer(token, resource)

    for (const item of (newDataTransfer ?? e.dataTransfer)?.items ?? []) {
      if (item.kind === 'file') {
        const f = item.getAsFile()!
        console.log(`[drop] new DT file of type ${item.type}`, f.name, f.type)
      } else {
        item.getAsString((data) => {
          console.log(`[drop] new DT string:`, data)
        })
      }
    }

    e.target!.dispatchEvent(
      new DragEvent('drop', {
        dataTransfer: newDataTransfer ?? e.dataTransfer,
        bubbles: true,
        cancelable: true,
        clientX: e.clientX,
        clientY: e.clientY,
        screenX: e.screenX,
        screenY: e.screenY
      })
    )

    // TODO: Expand / Improve for specific apps using existing app detection logic
    if (normalizeURL(location.hostname) === 'notion.so' && newDataTransfer?.getData('text/html')) {
      const contentHtml = newDataTransfer!.getData('text/html')
      const contentMarkdown = simpleHtmlToMarkdown(contentHtml)

      await navigator.clipboard.writeText(contentMarkdown)
      const pasteEvent = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: new DataTransfer()
      })
      pasteEvent.clipboardData?.setData('text/plain', contentMarkdown)
      ;(document.activeElement ?? document.body).dispatchEvent(pasteEvent)
    }
  } catch (error) {
    console.error('error handling drop:', error)
  } finally {
    isDropping = false
    dragDepth = 0
  }
}

function handleLocalFileDropBubble(e: DragEvent) {
  dragDepth = 0
  if (isDropping || isSurfResourceDrag(e)) return
  if (e.defaultPrevented || isNativeFileDropTarget(e.target)) return
  const droppedLocalPaths = extractDroppedLocalDocumentPaths(e)
  if (droppedLocalPaths.length === 0) return
  e.preventDefault()
  sendPageEvent(WebViewEventSendNames.Drop, {
    ...createDragEventCopy(e),
    dataTransfer: e.dataTransfer
  })
  documentIPC.send('local-document:drop', droppedLocalPaths)
}

async function createNewDataTransfer(
  token: string,
  resource: Resource
): Promise<DataTransfer | null> {
  console.time('[drop] fetching data')
  try {
    const buffer = await ipcRenderer.invoke('webview-read-resource-data', {
      token,
      resourceId: resource.id
    })
    console.timeEnd('[drop] fetching data')

    if (!buffer) return null
    const file = new File([buffer], resource.metadata?.name || 'file', {
      type: resource.type || 'application/octet-stream'
    })
    console.log('[drop] created file: ', file.name, file.type, file)

    const newDataTransfer = new DataTransfer()

    if (
      resource.type === ResourceTypes.ARTICLE ||
      resource.type === ResourceTypes.LINK ||
      resource.type.startsWith(ResourceTypes.POST) ||
      resource.type.startsWith(ResourceTypes.DOCUMENT)
    ) {
      const sourceURI = (resource as ResourceArticle).metadata?.sourceURI
      if (sourceURI) newDataTransfer.setData('text/uri-list', sourceURI)

      if (resource.type === ResourceTypes.DOCUMENT_SPACE_NOTE) {
        const contentHtml = Buffer.from(buffer).toString()
        newDataTransfer.setData('text/html', contentHtml)
        const contentPlain =
          new DOMParser().parseFromString(contentHtml, 'text/html').body.textContent ?? ''
        newDataTransfer.setData('text/plain', contentPlain)
      }
    } else {
      newDataTransfer.items.add(file)
    }

    return newDataTransfer
  } catch (error) {
    console.error('error fetching file:', error)
    return null
  }
}

const handleSurfDragEnterLeave = (eventType: 'dragenter' | 'dragleave') => {
  let isHandling = false
  return (e: DragEvent) => {
    // Never hijack or replace native page drag events (sliders, puzzle tiles, Kanban, file uploads).
    // Only synthesize dummy file items when dragging an internal Surf resource from the sidebar.
    if (isHandling || !isSurfResourceDrag(e)) return
    isHandling = true
    e.preventDefault()
    e.stopImmediatePropagation()

    const dummyFile = new File([new ArrayBuffer(1)], 'dummy', { type: 'application/octet-stream' })
    const newDataTransfer = new DataTransfer()
    newDataTransfer.items.add(dummyFile)

    e.target?.dispatchEvent(
      new DragEvent(eventType, {
        ...e,
        dataTransfer: newDataTransfer,
        relatedTarget: e.relatedTarget,
        bubbles: true,
        cancelable: true,
        clientX: e.clientX,
        clientY: e.clientY,
        screenX: e.screenX,
        screenY: e.screenY
      })
    )
    isHandling = false
  }
}

// Keep subframes (Turnstile, reCAPTCHA, hCaptcha, OAuth iframes) completely untouched by
// Surf's tab UI listeners so verification widgets receive clean, native trusted DOM events.
if (process.isMainFrame) {
  // Report only the first trusted edit; never read or transmit form content.
  observeFormActivity(window, () => {
    ipcRenderer.send('webview-page-event', WebViewEventSendNames.FormActivity, true)
  })

  window.addEventListener('DOMContentLoaded', () => {
    // When a text is selected and the user starts typing again, disable the handle again
    window.addEventListener('keydown', (e: KeyboardEvent) => {
      const div = document.getElementById('horizonTextDragHandle')
      if (!div) return
      if (e.target === div || div.contains(e.target as Node)) return
      if (e.key.length === 1) {
        div.parentNode?.removeChild(div)
      }
    })

    document.addEventListener('dragend', () => {
      const div = document.getElementById('horizonTextDragHandle')
      if (div) {
        div.parentNode?.removeChild(div)
        window.getSelection()?.removeAllRanges()
      }
    })

    document.addEventListener('dragstart', (event: DragEvent) => {
      const div = document.getElementById('horizonTextDragHandle')
      if (div && (event.target === div || div.contains(event.target as Node))) {
        event.dataTransfer?.setData('text/space-source', window.location.href)
      }
    })
  })

  window.addEventListener(
    'click',
    (event: MouseEvent) => {
      sendPageEvent(WebViewEventSendNames.MouseClick, {
        button: event.button,
        clientX: event.clientX,
        clientY: event.clientY
      })
    },
    { passive: true }
  )

  window.addEventListener('keydown', async (event: KeyboardEvent) => {
    // Ignore synthetic events that are not user generated
    if (!event.isTrusted) {
      return
    }

    if (event.altKey && event.code === 'KeyP') {
      if (!document.pictureInPictureElement) handleReuqestEnterPictureInPicture()
      else handleReuqestExitPictureInPicture()
    }

    if ((event.key === '+' || event.key === '-') && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
    }

    if (
      (event.ctrlKey || event.metaKey) &&
      (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
    ) {
      const inputFocused =
        document.activeElement?.tagName === 'INPUT' ||
        document.activeElement?.tagName === 'TEXTAREA' ||
        (document.activeElement as HTMLElement)?.isContentEditable
      if (inputFocused) {
        return
      }
    }

    // Only forward shortcut-eligible keydowns across IPC to Core; regular typing
    // keys never trigger browser shortcuts and previously caused 2 IPC messages per keystroke.
    const isShortcutCandidate =
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.key === 'Escape' ||
      /^F([1-9]|1[0-2])$/.test(event.key)
    if (!isShortcutCandidate) return

    sendPageEvent(WebViewEventSendNames.KeyDown, {
      key: event.key,
      code: event.code,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      shiftKey: event.shiftKey,
      altKey: event.altKey
    })
  })

  window.addEventListener(
    'dragover',
    (e: DragEvent) => {
      if (!isSurfResourceDrag(e)) return
      e.preventDefault()
      sendPageEvent(WebViewEventSendNames.DragOver, createDragEventCopy(e))
    },
    { capture: true }
  )

  // Allow dropping local OS documents onto pages that do not handle file drops themselves,
  // without cancelling dragover ahead of the page's own HTML5 drag-and-drop handlers.
  window.addEventListener(
    'dragover',
    (e: DragEvent) => {
      if (isSurfResourceDrag(e) || !isFileDrag(e)) return
      if (!e.defaultPrevented && !isNativeFileDropTarget(e.target)) {
        e.preventDefault()
      }
    },
    { capture: false }
  )

  window.addEventListener(
    'drag',
    (event: DragEvent) => {
      if (!isSurfResourceDrag(event)) return
      sendPageEvent(WebViewEventSendNames.Drag, createDragEventCopy(event))
    },
    { capture: true }
  )

  window.addEventListener(
    'dragenter',
    (e: DragEvent) => {
      if (!isSurfResourceDrag(e) && !isFileDrag(e)) return
      dragDepth++
      if (dragDepth > 1) return
      sendPageEvent(WebViewEventSendNames.DragEnter, createDragEventCopy(e))
    },
    { passive: true, capture: true }
  )

  window.addEventListener(
    'dragleave',
    (e: DragEvent) => {
      if (!isSurfResourceDrag(e) && !isFileDrag(e)) return
      dragDepth--
      if (dragDepth > 0) return
      dragDepth = 0
      sendPageEvent(WebViewEventSendNames.DragLeave, createDragEventCopy(e))
    },
    { passive: true, capture: true }
  )

  window.addEventListener('drop', handleSurfResourceDrop, { capture: true })
  window.addEventListener('drop', handleLocalFileDropBubble, { capture: false })
  window.addEventListener('dragenter', handleSurfDragEnterLeave('dragenter'), { capture: true })
  window.addEventListener('dragleave', handleSurfDragEnterLeave('dragleave'), { capture: true })

  window.addEventListener('focus', () => {
    sendPageEvent(WebViewEventSendNames.Focus)
  })

  // Zen-style Glance preview:
  // 1) Alt+Click on any HTTP(S) link opens a floating preview without creating a tab.
  // 2) Plain left-click on an external link inside an <article> (e.g. Medium/blog citations)
  //    opens in Glance when enabled, keeping the article in place until promoted to a tab.
  let openLinksInGlanceEnabled = !process.argv.includes('--openLinksInGlance=0')
  ipcRenderer.on('nitorel:open-links-in-glance', (_event, enabled: boolean) => {
    openLinksInGlanceEnabled = enabled !== false
  })

  window.addEventListener(
    'click',
    (event: MouseEvent) => {
      if (event.button !== 0) return
      const target = event.target as Element | null
      const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!anchor?.href) return
      if (!/^https?:\/\//i.test(anchor.href)) return

      const isAltClick = event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
      if (isAltClick) {
        event.preventDefault()
        event.stopPropagation()
        ipcRenderer.send('webview-page-event', 'glance_open', { url: anchor.href })
        return
      }

      if (
        !openLinksInGlanceEnabled ||
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      ) {
        return
      }
      if (anchor.hasAttribute('download')) return
      const rawHref = (anchor.getAttribute('href') || '').trim()
      if (!rawHref || rawHref.startsWith('#') || /^javascript:/i.test(rawHref)) return
      const anchorTarget = (anchor.getAttribute('target') || '').trim().toLowerCase()
      if (anchorTarget === '_blank') {
        // Handled cleanly via setWindowOpenHandler -> BrowserService -> Glance (preserves OAuth popups).
        return
      }
      if (!anchor.closest('article')) return
      if (!shouldOpenArticleLinkInGlance(window.location.href, anchor.href, true)) return

      event.preventDefault()
      event.stopPropagation()
      ipcRenderer.send('webview-page-event', 'glance_open', { url: anchor.href })
    },
    { capture: true }
  )
}

function sendPageEvent<T extends keyof WebViewSendEvents>(
  name: T,
  data?: WebViewSendEvents[T]
): void {
  console.debug('Sending page event', name, data)
  ipcRenderer.send('webview-page-event', name, data)
}

ipcRenderer.on('webview-event', (_event, payload) => {
  const { type, data } = payload
  console.log('Received webview event', type, data)
  if (type === WebViewEventReceiveNames.GetSelection) {
    const selection = window.getSelection()
    const text = selection?.toString().trim()

    sendPageEvent(WebViewEventSendNames.Selection, text)
  } else if (type === WebViewEventReceiveNames.GetResource) {
    runResourceDetection()
  } else if (type === WebViewEventReceiveNames.GetApp) {
    runAppDetection()
  } else if (type === WebViewEventReceiveNames.RunAction) {
    runServiceAction(data.id, data.inputs)
  } else if (type === WebViewEventReceiveNames.HighlightText) {
    handleHighlightText(data)
  } else if (type === WebViewEventReceiveNames.HighlightSelectionQuote) {
    highlightVerifiedWebQuote(document, {
      exact: data?.exact ?? '',
      prefix: data?.prefix ?? '',
      suffix: data?.suffix ?? '',
      unambiguous: data?.unambiguous === true
    })
  } else if (type == WebViewEventReceiveNames.SeekToTimestamp) {
    handleSeekToTimestamp(data)
  } else if (type === WebViewEventReceiveNames.GoToPDFPage) {
    handleGoToPDFPage(data)
  } else if (type === WebViewEventReceiveNames.RequestExitPIP) {
    handleReuqestExitPictureInPicture()
  } else if (type === WebViewEventReceiveNames.RequestPIPState) {
    sendPageEvent(WebViewEventSendNames.PIPState, {
      pip: document.pictureInPictureElement !== null
    })
  }
})
if (process.isMainFrame) {
  initRendererAppLanguage()
  void ipcRenderer
    .invoke('get-user-config')
    .then((cfg: { settings?: { app_language?: unknown } } | null | undefined) => {
      if (cfg?.settings?.app_language !== undefined) {
        setAppLanguage(cfg.settings.app_language)
      }
    })
    .catch(() => {})
  ipcRenderer.on(
    'user-config-settings-change',
    (_event, settings: { app_language?: unknown } | null | undefined) => {
      if (settings?.app_language !== undefined) {
        setAppLanguage(settings.app_language)
      }
    }
  )

  // Handle special permission events
  window.addEventListener(WebViewGestureRequiredEventNames.RequestEnterPIP, () => {
    handleReuqestEnterPictureInPicture()
  })

  window.addEventListener('submit', (e: Event) => {
    const form = e.target instanceof HTMLFormElement ? e.target : null
    const rawAction = form?.getAttribute('action')?.trim()
    if (!rawAction) return
    try {
      const protocol = new URL(rawAction, window.location.href).protocol
      if (protocol === 'http:' && window.location.protocol === 'https:') {
        if (
          !confirm(
            pickLang(
              'Uyarı: Bu formu güvenli olmayan bir bağlantı üzerinden gönderiyorsun; gönderdiğin veriler başkaları tarafından görülebilir. Devam etmek istediğine emin misin?',
              'Warning: You are submitting this form over an insecure connection; the data you send could be visible to others. Are you sure you want to continue?'
            )
          )
        ) {
          e.stopPropagation()
          e.preventDefault()
        }
      }
    } catch {
      // Ignore non-URL form actions
    }
  })

  window.addEventListener('fullscreenchange', () => {
    sendPageEvent(WebViewEventSendNames.FullscreenChange, {
      fullscreen: document.fullscreenElement != undefined
    })
  })
}

if (process.isMainFrame && window.top === window) {
  initPasswordAutofillPreload()
  observeWebSelection({
    isPdfViewer: () => isInternalViewerURL(window.location.href, PDFViewerEntryPoint),
    onShow: (payload) => sendPageEvent(WebViewEventSendNames.SelectionCaptureShow, payload),
    onHide: () => sendPageEvent(WebViewEventSendNames.SelectionCaptureHide),
    onEscape: () => sendPageEvent(WebViewEventSendNames.SelectionCaptureEscape)
  })
}
