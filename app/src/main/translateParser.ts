import { pickLang } from '../shared/lang.mjs'

/**
 * Pure parsers and request/error helpers for Nitorel Surf selection translation.
 * Pure module (no Electron imports) so it can be unit-tested with Node.
 */

export interface ParsedTranslation {
  translatedText: string
  detectedSourceLang: string
}

export type TranslateEndpointId = 'gtx' | 'dict-chrome-ex'

export interface TranslateEndpointRequest {
  id: TranslateEndpointId
  url: string
  method: 'POST'
  headers: Record<string, string>
  body: string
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

export function parseDictChromeExTranslation(payload: unknown): ParsedTranslation | null {
  if (!Array.isArray(payload) || payload.length === 0) return null
  const chunks: string[] = []
  let detectedSourceLang = ''
  for (const item of payload) {
    if (typeof item === 'string') {
      chunks.push(item)
    } else if (Array.isArray(item) && typeof item[0] === 'string') {
      chunks.push(item[0])
      if (!detectedSourceLang && typeof item[1] === 'string' && item[1].trim()) {
        detectedSourceLang = item[1].trim().toLowerCase()
      }
    }
  }
  const translatedText = chunks.join('').trim()
  if (!translatedText) return null
  return { translatedText, detectedSourceLang }
}

export function parseTranslationForEndpoint(
  endpointId: TranslateEndpointId,
  payload: unknown
): ParsedTranslation | null {
  return endpointId === 'gtx' ? parseGtxTranslation(payload) : parseDictChromeExTranslation(payload)
}

export function buildTranslateRequests(
  source: string,
  targetLang = 'tr'
): TranslateEndpointRequest[] {
  const tl = encodeURIComponent(targetLang.trim() || 'tr')
  const body = new URLSearchParams({ q: source }).toString()
  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8'
  }
  return [
    {
      id: 'gtx',
      url: `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${tl}&dt=t`,
      method: 'POST',
      headers,
      body
    },
    {
      id: 'dict-chrome-ex',
      url: `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=${tl}`,
      method: 'POST',
      headers,
      body
    }
  ]
}

export function formatTranslationHttpError(status: number): string {
  if (status === 429) {
    return pickLang(
      'Çeviri servisi geçici olarak hız sınırına ulaştı. Kısa süre sonra tekrar deneyin.',
      'Translation service is temporarily rate-limited. Try again shortly.'
    )
  }
  return pickLang(
    'Çeviri servisine şu an ulaşılamadı.',
    'Translation service is currently unreachable.'
  )
}
