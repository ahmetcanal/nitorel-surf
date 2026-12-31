import { pickLang } from '@deta/utils/i18n'

type Archive = Map<string, Uint8Array>

function xml(archive: Archive, path: string): Document {
  const data = archive.get(path)
  if (!data) throw new Error(pickLang(`Eksik arşiv girdisi: ${path}`, `Missing entry: ${path}`))

  const source = new TextDecoder().decode(data)

  if (/<!DOCTYPE|<!ENTITY/i.test(source)) {
    throw new Error(pickLang('Güvensiz XML bildirimi', 'Unsafe XML declaration'))
  }

  const document = new DOMParser().parseFromString(source, 'application/xml')

  if (document.getElementsByTagName('parsererror').length) {
    throw new Error(pickLang('Geçersiz belge XML’i', 'Invalid document XML'))
  }

  return document
}

function elements(root: Document | Element, name: string): Element[] {
  return Array.from(root.getElementsByTagNameNS('*', name))
}

export function readDocx(archive: Archive): string[] {
  const document = xml(archive, 'word/document.xml')

  return elements(document, 'p').map((paragraph) =>
    elements(paragraph, 't')
      .map((node) => node.textContent ?? '')
      .join('')
  )
}

export function readOdt(archive: Archive): string[] {
  const document = xml(archive, 'content.xml')

  return Array.from(document.getElementsByTagName('*'))
    .filter(
      (node) =>
        node.namespaceURI === 'urn:oasis:names:tc:opendocument:xmlns:text:1.0' &&
        ['p', 'h'].includes(node.localName)
    )
    .map((node) => node.textContent ?? '')
}

export interface DocumentSheet {
  name: string
  rows: string[][]
}

export function readOds(archive: Archive): DocumentSheet[] {
  const document = xml(archive, 'content.xml')
  const ns = 'urn:oasis:names:tc:opendocument:xmlns:table:1.0'

  return elements(document, 'table').map((table) => {
    const rows: string[][] = []

    for (const row of elements(table, 'table-row')) {
      const cells: string[] = []

      for (const cell of Array.from(row.children)) {
        if (!['table-cell', 'covered-table-cell'].includes(cell.localName)) continue

        const repeat = Math.min(
          256,
          Math.max(1, Number(cell.getAttributeNS(ns, 'number-columns-repeated')) || 1)
        )

        for (let i = 0; i < repeat && cells.length < 256; i++) {
          cells.push(cell.textContent ?? '')
        }
      }

      const repeat = Math.min(
        10000,
        Math.max(1, Number(row.getAttributeNS(ns, 'number-rows-repeated')) || 1)
      )

      for (let i = 0; i < repeat && rows.length < 10000; i++) {
        rows.push([...cells])
      }

      if (rows.length >= 10000) break
    }

    return {
      name: table.getAttributeNS(ns, 'name') || pickLang('Sayfa', 'Sheet'),
      rows
    }
  })
}

export function readXlsx(archive: Archive): DocumentSheet[] {
  const shared = archive.has('xl/sharedStrings.xml')
    ? elements(xml(archive, 'xl/sharedStrings.xml'), 'si').map((item) =>
        elements(item, 't')
          .map((node) => node.textContent ?? '')
          .join('')
      )
    : []

  return [...archive.keys()]
    .filter((path) => /^xl\/worksheets\/sheet\d+\.xml$/.test(path))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map((path) => ({
      name: path.split('/').pop()!.replace('.xml', ''),
      rows: elements(xml(archive, path), 'row')
        .slice(0, 10000)
        .map((row) => {
          const values: string[] = []

          for (const cell of elements(row, 'c')) {
            const reference = cell.getAttribute('r') ?? ''
            const letters = reference.match(/^[A-Z]+/)?.[0]

            if (!letters) continue

            let column = 0
            for (const letter of letters) {
              column = column * 26 + letter.charCodeAt(0) - 64
            }

            if (column < 1 || column > 256) continue

            const type = cell.getAttribute('t')
            const raw = elements(cell, 'v')[0]?.textContent ?? ''

            values[column - 1] =
              type === 's'
                ? (shared[Number(raw)] ?? '')
                : type === 'inlineStr'
                  ? elements(cell, 't')
                      .map((node) => node.textContent ?? '')
                      .join('')
                  : raw
          }

          return Array.from(values, (value) => value ?? '')
        })
    }))
}

export function readEpub(archive: Archive): Array<{ path: string; html: string }> {
  const container = xml(archive, 'META-INF/container.xml')
  const packagePath = elements(container, 'rootfile')[0]?.getAttribute('full-path')

  if (!packagePath) throw new Error(pickLang('Geçersiz EPUB paketi', 'Invalid EPUB package'))

  const packageDoc = xml(archive, packagePath)
  const manifest = new Map(
    elements(packageDoc, 'item').map((item) => [item.getAttribute('id'), item.getAttribute('href')])
  )

  const base = new URL(packagePath, 'https://document.invalid/')

  return elements(packageDoc, 'itemref').map((item) => {
    const href = manifest.get(item.getAttribute('idref'))

    if (!href) throw new Error(pickLang('Eksik EPUB bölümü', 'Missing EPUB chapter'))

    const url = new URL(href, base)

    if (url.origin !== base.origin) {
      throw new Error(pickLang('Harici EPUB bölümü engellendi', 'External EPUB chapter blocked'))
    }

    const path = decodeURIComponent(url.pathname.slice(1))
    const data = archive.get(path)

    if (!data) {
      throw new Error(pickLang('Eksik EPUB bölüm içeriği', 'Missing EPUB chapter content'))
    }

    return {
      path,
      html: new TextDecoder().decode(data)
    }
  })
}
