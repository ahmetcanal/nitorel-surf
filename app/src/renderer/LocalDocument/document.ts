import { renderPdf } from './pdfContent'
import DOMPurify from 'dompurify'
import { readDocx, readOdt, readOds, readXlsx, readEpub } from './archiveContent'
import {
  detectSystemLanguage,
  initRendererAppLanguage,
  pickLang,
  setAppLanguage
} from '@deta/utils/i18n'

import { decodeDocument, formatJson, parseDelimited } from '../../main/localDocumentContent'

import type { DocumentKind } from '../../main/localDocumentFormats'

initRendererAppLanguage()
if (!(window as unknown as { api?: unknown }).api) {
  const paramLang = new URLSearchParams(window.location.search).get('lang')
  setAppLanguage(paramLang ?? detectSystemLanguage())
}

const content = document.getElementById('document-content')!
const name = document.getElementById('document-name')!
const format = document.getElementById('document-format')!

document.title = pickLang('Nitorel Surf — Belge', 'Nitorel Surf — Document')
name.textContent = pickLang('Yerel belge', 'Local document')
content.textContent = pickLang('Belge yükleniyor…', 'Loading document…')

const objectUrls = new Set<string>()

function clearContent() {
  for (const url of objectUrls) URL.revokeObjectURL(url)
  objectUrls.clear()
  content.replaceChildren()
}

window.addEventListener('pagehide', clearContent)

function text(value: string) {
  const pre = document.createElement('pre')
  pre.textContent = value
  content.append(pre)
}

function paragraph(value: string) {
  const p = document.createElement('p')
  p.textContent = value
  content.append(p)
}

function heading(value: string) {
  const h = document.createElement('h2')
  h.textContent = value
  content.append(h)
}

function table(rows: string[][]) {
  const wrapper = document.createElement('div')
  wrapper.className = 'table-scroll'
  const table = document.createElement('table')
  const body = table.createTBody()

  for (const row of rows) {
    const tr = body.insertRow()

    for (const value of row) {
      tr.insertCell().textContent = value
    }
  }

  wrapper.append(table)
  content.append(wrapper)
}

function safeHtml(source: string) {
  const fragment = DOMPurify.sanitize(source, {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: [
      'article',
      'section',
      'div',
      'span',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'p',
      'br',
      'hr',
      'strong',
      'b',
      'em',
      'i',
      'u',
      's',
      'blockquote',
      'pre',
      'code',
      'ul',
      'ol',
      'li',
      'table',
      'thead',
      'tbody',
      'tfoot',
      'tr',
      'td',
      'th',
      'sup',
      'sub',
      'figure',
      'figcaption',
      'a'
    ],
    ALLOWED_ATTR: ['colspan', 'rowspan'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false
  })

  content.append(fragment)
}

function renderLocalHtml(source: string) {
  const parsed = new DOMParser().parseFromString(source, 'text/html')

  parsed
    .querySelectorAll('base, meta[http-equiv], script, iframe, object, embed, link, form')
    .forEach((node) => node.remove())

  const sanitized = DOMPurify.sanitize(parsed.documentElement.outerHTML, {
    WHOLE_DOCUMENT: true,
    ADD_TAGS: ['style'],
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'base', 'link', 'form'],
    FORBID_ATTR: ['srcset', 'action', 'formaction']
  })

  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', '')
  frame.referrerPolicy = 'no-referrer'
  frame.title = 'HTML'
  frame.className = 'local-html-preview'

  frame.srcdoc = sanitized

  document.body.classList.add('html-document')
  content.replaceChildren(frame)
}

interface LocalDocumentPayload {
  name: string
  kind: DocumentKind
  data: Uint8Array
  archive?: Map<string, Uint8Array>
  renderedMarkdown?: string
  appLanguage?: string
  language?: string
}

export async function renderDocument(payload: LocalDocumentPayload): Promise<void> {
  if (payload.appLanguage || payload.language) {
    setAppLanguage(payload.appLanguage ?? payload.language)
  }
  clearContent()

  name.textContent = payload.name
  format.textContent = payload.kind
  document.title = payload.name
  content.dataset.kind = payload.kind
  document.body.classList.remove('html-document')

  try {
    const extension = payload.name.split('.').pop()?.toLowerCase()
    const archive = payload.archive

    switch (payload.kind) {
      case 'html':
        renderLocalHtml(decodeDocument(payload.data))
        break

      case 'markdown':
        if (payload.renderedMarkdown === undefined) {
          throw new Error(
            pickLang('Markdown oluşturucu kullanılamıyor.', 'Markdown renderer unavailable')
          )
        }
        safeHtml(payload.renderedMarkdown)
        break

      case 'text':
        text(decodeDocument(payload.data))
        break

      case 'structured': {
        const source = decodeDocument(payload.data)
        text(extension === 'json' ? formatJson(source) : source)
        break
      }

      case 'table':
        table(parseDelimited(decodeDocument(payload.data), extension === 'tsv' ? '\t' : ','))
        break

      case 'image': {
        const mimeTypes: Record<string, string> = {
          png: 'image/png',
          jpg: 'image/jpeg',
          jpeg: 'image/jpeg',
          webp: 'image/webp',
          svg: 'image/svg+xml',
          gif: 'image/gif'
        }

        const mime = mimeTypes[extension ?? '']
        if (!mime) throw new Error(pickLang('Desteklenmeyen görsel biçimi.', 'Unsupported image'))

        const url = URL.createObjectURL(new Blob([Uint8Array.from(payload.data)], { type: mime }))

        objectUrls.add(url)

        const image = document.createElement('img')
        image.alt = payload.name
        image.src = url
        content.append(image)
        break
      }

      case 'office':
        if (!archive) {
          throw new Error(pickLang('Belge arşivi kullanılamıyor.', 'Document archive unavailable'))
        }

        for (const value of extension === 'docx' ? readDocx(archive) : readOdt(archive)) {
          paragraph(value)
        }
        break

      case 'spreadsheet':
        if (!archive) {
          throw new Error(
            pickLang('Tablo arşivi kullanılamıyor.', 'Spreadsheet archive unavailable')
          )
        }

        for (const sheet of extension === 'xlsx' ? readXlsx(archive) : readOds(archive)) {
          heading(sheet.name)
          table(sheet.rows)
        }
        break

      case 'book':
        if (!archive) {
          throw new Error(pickLang('EPUB arşivi kullanılamıyor.', 'EPUB archive unavailable'))
        }

        for (const chapter of readEpub(archive)) {
          const section = document.createElement('hr')
          content.append(section)
          safeHtml(chapter.html)
        }
        break

      case 'pdf':
        await renderPdf(payload.data, content)
        break
    }
  } catch (error) {
    clearContent()
    const message = document.createElement('div')
    message.className = 'document-error'
    message.setAttribute('role', 'alert')
    message.textContent =
      error instanceof Error
        ? error.message
        : pickLang('Belge görüntülenemedi.', 'Could not display document.')
    content.append(message)
  }
}

// Local document bootstrap
const bridge = (
  window as Window & {
    localDocument?: {
      load: () => Promise<LocalDocumentPayload>
    }
  }
).localDocument

async function initializeDocument() {
  try {
    if (!bridge) {
      throw new Error(pickLang('Belge bağlantısı kullanılamıyor.', 'Document bridge unavailable.'))
    }

    const payload = await bridge.load()
    await renderDocument(payload)
  } catch (error) {
    clearContent()

    const message = document.createElement('div')
    message.className = 'document-error'
    message.setAttribute('role', 'alert')
    message.textContent =
      error instanceof Error
        ? error.message
        : pickLang('Belge açılamadı.', 'Could not open document.')

    content.append(message)
  }
}

void initializeDocument()
