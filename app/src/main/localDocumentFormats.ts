export type DocumentKind =
  | 'html'
  | 'pdf'
  | 'markdown'
  | 'text'
  | 'image'
  | 'structured'
  | 'table'
  | 'book'
  | 'office'
  | 'spreadsheet'

export const LOCAL_DOCUMENT_FORMATS = {
  html: ['html', 'htm'],
  pdf: ['pdf'],
  markdown: ['md', 'markdown'],
  text: ['txt', 'log'],
  image: ['png', 'jpg', 'jpeg', 'webp', 'svg', 'gif'],
  structured: ['json', 'xml', 'yaml', 'yml'],
  table: ['csv', 'tsv'],
  book: ['epub'],
  office: ['docx', 'odt'],
  spreadsheet: ['xlsx', 'ods']
} as const satisfies Record<DocumentKind, readonly string[]>

export const LOCAL_DOCUMENT_EXTENSIONS = Object.values(LOCAL_DOCUMENT_FORMATS).flat()

export function getDocumentKind(filename: string): DocumentKind | undefined {
  const extension = filename.split('.').pop()?.toLowerCase()

  if (!extension) return undefined

  for (const [kind, extensions] of Object.entries(LOCAL_DOCUMENT_FORMATS)) {
    if ((extensions as readonly string[]).includes(extension)) {
      return kind as DocumentKind
    }
  }

  return undefined
}
