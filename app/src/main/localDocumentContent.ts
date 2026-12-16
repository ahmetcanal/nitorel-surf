export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export function decodeDocument(data: Uint8Array): string {
  if (data[0] === 0xff && data[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(data)
  }

  if (data[0] === 0xfe && data[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(data)
  }

  return new TextDecoder('utf-8').decode(data)
}

export function formatJson(source: string): string {
  try {
    return JSON.stringify(JSON.parse(source), null, 2)
  } catch {
    return source
  }
}

export function parseDelimited(source: string, delimiter = ','): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false

  const maxRows = 10000
  const maxColumns = 256

  function pushCell() {
    if (row.length >= maxColumns) {
      throw new Error('Column limit exceeded')
    }
    row.push(cell)
    cell = ''
  }

  function pushRow() {
    pushCell()
    rows.push(row)
    row = []
  }

  for (let i = 0; i < source.length; i++) {
    const char = source[i]

    if (char === '"') {
      if (quoted && source[i + 1] === '"') {
        cell += '"'
        i++
      } else if (quoted || cell.length === 0) {
        quoted = !quoted
      } else {
        cell += char
      }
    } else if (!quoted && char === delimiter) {
      pushCell()
    } else if (!quoted && (char === '\n' || char === '\r')) {
      if (char === '\r' && source[i + 1] === '\n') i++
      pushRow()
      if (rows.length >= maxRows && i < source.length - 1) {
        throw new Error('Row limit exceeded')
      }
    } else {
      cell += char
    }
  }

  if (quoted) throw new Error('Invalid quoted field')

  if (cell.length || row.length) pushRow()

  return rows
}

export function renderTable(rows: string[][]): string {
  return (
    '<table><tbody>' +
    rows
      .map(
        (row) => '<tr>' + row.map((cell) => '<td>' + escapeHtml(cell) + '</td>').join('') + '</tr>'
      )
      .join('') +
    '</tbody></table>'
  )
}

export function renderText(source: string): string {
  return '<pre>' + escapeHtml(source) + '</pre>'
}
