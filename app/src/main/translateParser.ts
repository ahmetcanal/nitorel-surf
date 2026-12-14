/**
 * Pure parser for Google Translate public `gtx` response payload.
 * Pure module (no Electron imports) so it can be unit-tested with Node.
 */

export interface ParsedTranslation {
  translatedText: string
  detectedSourceLang: string
}

export function parseGtxTranslation(payload: unknown): ParsedTranslation | null {
  if (!Array.isArray(payload) || !Array.isArray(payload[0])) return null
  const chunks: string[] = []
  for (const seg of payload[0]) {
    if (Array.isArray(seg) && typeof seg[0] === 'string') {
      chunks.push(seg[0])
    }
  }
  const translatedText = chunks.join('').trim()
  if (!translatedText) return null
  const detectedSourceLang = typeof payload[2] === 'string' ? payload[2].trim().toLowerCase() : ''
  return { translatedText, detectedSourceLang }
}
