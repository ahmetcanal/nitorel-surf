import { pickLang } from '../shared/lang.mjs'

/**
 * Pure policy, request builder, parser, and offline extractive fallback for
 * right-click page & selection summarization (no Electron imports).
 */

export const GEMINI_DEFAULT_MODEL = 'gemini-2.5-flash'
export const GEMINI_FALLBACK_MODEL = 'gemini-2.0-flash'
export const GEMINI_KEY_URL = 'https://aistudio.google.com/apikey'
export const MAX_SUMMARY_INPUT_CHARS = 18_000

export function sanitizeGeminiApiKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (trimmed.length < 20 || trimmed.length > 160) return null
  if (!/^[\x21-\x7e]+$/.test(trimmed)) return null
  return trimmed
}

export interface SummarizePromptInput {
  title: string
  url: string
  content: string
  isSelection?: boolean
}

export interface GeminiRequestSpec {
  model: string
  url: string
  headers: Record<string, string>
  body: string
}

export function buildGeminiSummarizeRequest(
  apiKey: string,
  model: string,
  input: SummarizePromptInput
): GeminiRequestSpec {
  const cleanContent = input.content.trim().slice(0, MAX_SUMMARY_INPUT_CHARS)
  const cleanTitle = (input.title || '').trim().slice(0, 240)
  const cleanUrl = (input.url || '').trim().slice(0, 400)
  const kindLabelTr = input.isSelection ? 'Seçili metni' : 'Web sayfasını'
  const kindLabelEn = input.isSelection ? 'the selected text' : 'the web page'

  const prompt = [
    pickLang(
      `${kindLabelTr} Türkçe olarak net, akıcı ve yüksek bilgi yoğunluklu şekilde özetle.`,
      `Summarize ${kindLabelEn} clearly, concisely, and with high information density in English.`
    ),
    pickLang('Kurallar:', 'Rules:'),
    pickLang('- Önce 1-2 cümlelik "Ana Fikir" yaz.', '- Start with a 1-2 sentence "Main Idea".'),
    pickLang(
      '- Ardından 4-6 kısa ve somut madde halinde "Önemli Noktalar" çıkar.',
      '- Then list 4-6 short, concrete bullet points under "Key Takeaways".'
    ),
    pickLang(
      '- Sayfa bir ürün/landing sayfasıysa ne sunduğunu, kime hitap ettiğini ve öne çıkan farklarını belirt; makale/dokümansa temel argümanları ve sonuçları özetle.',
      '- If it is a product or landing page, state what it offers, who it is for, and its standout differences; if it is an article or documentation, summarize the main arguments and conclusions.'
    ),
    pickLang(
      '- Gereksiz giriş cümleleri ("Bu sayfa şunu anlatmaktadır...") kullanma; düz metin ve madde işaretleri (•) kullan.',
      '- Avoid filler introductions ("This page explains..."); use plain text and bullet points (•).'
    ),
    '',
    cleanTitle ? pickLang(`Başlık: ${cleanTitle}`, `Title: ${cleanTitle}`) : '',
    cleanUrl ? pickLang(`Adres: ${cleanUrl}`, `URL: ${cleanUrl}`) : '',
    pickLang('İçerik:', 'Content:'),
    cleanContent
  ]
    .filter(Boolean)
    .join('\n')

  return {
    model,
    url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'x-goog-api-key': apiKey
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.25,
        maxOutputTokens: 700
      }
    })
  }
}

export function parseGeminiResponse(json: unknown): string | null {
  if (!json || typeof json !== 'object') return null
  const candidates = (json as { candidates?: unknown }).candidates
  if (!Array.isArray(candidates) || candidates.length === 0) return null
  const first = candidates[0] as { content?: { parts?: Array<{ text?: unknown }> } }
  const parts = first?.content?.parts
  if (!Array.isArray(parts)) return null
  const text = parts
    .map((p) => (typeof p?.text === 'string' ? p.text : ''))
    .join('')
    .trim()
  return text || null
}

export function formatGeminiHttpError(status: number): string {
  if (status === 400 || status === 401 || status === 403) {
    return pickLang(
      'Gemini API anahtarı geçersiz veya yetkisiz. Ayarlar → Genel bölümünden kontrol edin.',
      'Gemini API key is invalid or unauthorized. Check it in Settings → General.'
    )
  }
  if (status === 429) {
    return pickLang(
      'Ücretsiz Gemini istek sınırına ulaşıldı. Biraz sonra tekrar deneyin.',
      'Free Gemini rate limit reached. Try again in a moment.'
    )
  }
  if (status >= 500) {
    return pickLang(
      `Gemini sunucusu geçici olarak yanıt vermiyor (HTTP ${status}).`,
      `Gemini server is temporarily unavailable (HTTP ${status}).`
    )
  }
  return pickLang(`Özet alınamadı (HTTP ${status}).`, `Could not get summary (HTTP ${status}).`)
}

export function buildLocalExtractiveSummary(input: {
  title: string
  content: string
  headings?: string[]
}): string {
  const clean = input.content.replace(/\s+/g, ' ').trim()
  if (!clean) {
    return pickLang(
      'Bu sayfadan özetlenecek yeterli metin çıkarılamadı.',
      'Could not extract enough text from this page to summarize.'
    )
  }

  const words = clean.split(/\s+/).length
  const readMin = Math.max(1, Math.round(words / 200))

  const rawSentences = clean
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 35 && s.length <= 360)

  const picked: string[] = []
  const seen = new Set<string>()
  for (const s of rawSentences) {
    const key = s.toLocaleLowerCase('tr').slice(0, 48)
    if (seen.has(key)) continue
    seen.add(key)
    picked.push(s)
    if (picked.length >= 4) break
  }

  const lines: string[] = []
  if (input.title.trim()) {
    lines.push(
      pickLang(
        `${input.title.trim()} · ~${readMin} dk okuma`,
        `${input.title.trim()} · ~${readMin} min read`
      )
    )
  } else {
    lines.push(
      pickLang(`Tahmini okuma süresi: ~${readMin} dk`, `Estimated reading time: ~${readMin} min`)
    )
  }

  const headings = (input.headings ?? [])
    .map((h) => h.trim())
    .filter((h) => h.length >= 3 && h.length <= 90)
    .slice(0, 4)
  if (headings.length > 0) {
    lines.push('', pickLang('Öne Çıkan Başlıklar:', 'Key Headings:'))
    for (const h of headings) lines.push(`• ${h}`)
  }

  if (picked.length > 0) {
    lines.push('', pickLang('Hızlı Özet:', 'Quick Summary:'))
    for (const s of picked) lines.push(`• ${s}`)
  } else {
    lines.push('', clean.slice(0, 480) + (clean.length > 480 ? '…' : ''))
  }

  return lines.join('\n')
}
