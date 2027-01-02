import { pickLang } from '../shared/lang.mjs'

function isLocalOrLanHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (!host) return false
  if (
    host === 'localhost' ||
    host === '::1' ||
    !host.includes('.') ||
    host.endsWith('.local') ||
    host.endsWith('.lan') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa')
  ) {
    return true
  }
  if (host.includes(':')) {
    return /^(fe80|fc|fd)/.test(host)
  }
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host)
  if (!m) return false
  const a = Number(m[1])
  const b = Number(m[2])
  return (
    a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127)
  )
}

/**
 * Pure policy, request builder, and response parser for user-configured
 * OpenAI-compatible AI servers (Ollama, LM Studio, llama.cpp, vLLM, OpenRouter, OpenAI).
 * No Electron imports so this module can be unit-tested directly with `node --test`.
 */

export const MAX_CUSTOM_CHAT_CONTEXT_CHARS = 12_000
export const MAX_CUSTOM_CHAT_HISTORY_MESSAGES = 12
export const MAX_CUSTOM_CHAT_MESSAGE_CHARS = 8_000

export type OpenAICompatiblePreset = {
  id: string
  label: string
  baseUrl: string
  sampleModel: string
  needsKey: boolean
}

export const OPENAI_COMPATIBLE_PRESETS: readonly OpenAICompatiblePreset[] = [
  {
    id: 'ollama',
    label: 'Ollama (Lokal)',
    baseUrl: 'http://localhost:11434/v1',
    sampleModel: 'llama3.2',
    needsKey: false
  },
  {
    id: 'lmstudio',
    label: 'LM Studio (Lokal)',
    baseUrl: 'http://localhost:1234/v1',
    sampleModel: 'local-model',
    needsKey: false
  },
  {
    id: 'llamacpp',
    label: 'llama.cpp (Lokal)',
    baseUrl: 'http://localhost:8080/v1',
    sampleModel: 'default',
    needsKey: false
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    sampleModel: 'openai/gpt-4o-mini',
    needsKey: true
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    sampleModel: 'gpt-4o-mini',
    needsKey: true
  }
]

/**
 * Normalizes and validates an OpenAI-compatible server base URL.
 * - Accepts `https://` for any host.
 * - Accepts `http://` ONLY for loopback or private LAN hosts (Ollama, LM Studio, homelab).
 * - Rejects embedded credentials, query strings, fragments, and non-HTTP(S) schemes.
 * - Strips trailing `/chat/completions`, `/models`, and trailing slashes.
 */
export function sanitizeOpenAIBaseUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 500) return null

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }

  if (parsed.username || parsed.password) return null
  if (parsed.search || parsed.hash) return null

  if (parsed.protocol === 'http:') {
    if (!isLocalOrLanHost(parsed.hostname)) return null
  } else if (parsed.protocol !== 'https:') {
    return null
  }

  let pathname = parsed.pathname.replace(/\/+$/, '')
  pathname = pathname.replace(/\/chat\/completions$/i, '')
  pathname = pathname.replace(/\/models$/i, '')
  pathname = pathname.replace(/\/+$/, '')

  return `${parsed.origin}${pathname}`
}

export function buildOpenAIEndpoint(
  baseUrl: string,
  suffix: 'chat/completions' | 'models'
): string {
  const clean = sanitizeOpenAIBaseUrl(baseUrl)
  if (!clean) {
    throw new Error('Invalid OpenAI-compatible base URL')
  }
  const parsed = new URL(clean)
  const pathname = parsed.pathname.replace(/\/+$/, '')
  // If the user gave a bare origin like `http://localhost:11434`, append `/v1/...` automatically.
  const prefix = pathname === '' ? '/v1' : pathname
  return `${parsed.origin}${prefix}/${suffix}`
}

export function sanitizeOpenAIModel(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 160) return null
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i)
    if (code < 0x20 || code === 0x7f) return null
  }
  return trimmed
}

export function sanitizeOpenAIApiKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (trimmed.length < 4 || trimmed.length > 320) return null
  if (!/^[\x21-\x7e]+$/.test(trimmed)) return null
  return trimmed
}

export type CustomChatMessage = {
  role: 'user' | 'assistant'
  content: string
}

export type CustomChatContext = {
  kind: 'page' | 'selection' | 'multi-tab'
  text: string
  title?: string
}

export interface MultiTabSourceEntry {
  title: string
  url: string
  text: string
}

export function sanitizeAiProfileId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const clean = raw.trim().slice(0, 64)
  return /^[a-z0-9_-]{1,64}$/i.test(clean) ? clean : null
}

export function sanitizeAiProfileName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const clean = raw.replace(/\s+/g, ' ').trim().slice(0, 64)
  return clean || null
}

/**
 * Combines readable text from 2–4 open tabs into a single bounded synthesis context,
 * fairly splitting the character budget across tabs so no single page starves the rest.
 */
export function buildMultiTabContextText(
  tabs: readonly MultiTabSourceEntry[],
  maxTotalChars = MAX_CUSTOM_CHAT_CONTEXT_CHARS
): { text: string; includedCount: number; truncated: boolean } {
  const valid = tabs
    .map((t) => ({
      title: (t.title || '').replace(/\s+/g, ' ').trim().slice(0, 140),
      url: (t.url || '').trim().slice(0, 300),
      text: (t.text || '').trim()
    }))
    .filter((t) => t.text.length > 0)
    .slice(0, 4)

  if (valid.length === 0) {
    return { text: '', includedCount: 0, truncated: false }
  }

  const headerReserve = valid.length * 180
  const bodyBudget = Math.max(800, maxTotalChars - headerReserve)
  const perTabBudget = Math.floor(bodyBudget / valid.length)

  let truncated = false
  const sections: string[] = []
  valid.forEach((tab, idx) => {
    let host = ''
    try {
      host = new URL(tab.url).hostname.replace(/^www\./, '')
    } catch {
      host = ''
    }
    const label = tab.title || host || `Tab ${idx + 1}`
    const slice = tab.text.slice(0, perTabBudget)
    if (tab.text.length > perTabBudget) truncated = true
    sections.push(`### [${idx + 1}] ${label}${host ? ` (${host})` : ''}\n${slice}`)
  })

  const combined = sections.join('\n\n---\n\n').slice(0, maxTotalChars)
  return { text: combined, includedCount: valid.length, truncated }
}

export function parseOpenAISseLine(line: string): { done: boolean; delta: string } {
  const trimmed = line.trim()
  if (!trimmed || !trimmed.startsWith('data:')) {
    return { done: false, delta: '' }
  }
  const payload = trimmed.slice(5).trim()
  if (!payload) return { done: false, delta: '' }
  if (payload === '[DONE]') return { done: true, delta: '' }
  try {
    const json = JSON.parse(payload) as {
      choices?: Array<{
        delta?: { content?: unknown }
        message?: { content?: unknown }
        text?: unknown
      }>
    }
    const first = json?.choices?.[0]
    const raw = first?.delta?.content ?? first?.text ?? first?.message?.content
    if (typeof raw === 'string') return { done: false, delta: raw }
    if (Array.isArray(raw)) {
      const joined = raw
        .map((p) =>
          typeof p === 'string'
            ? p
            : p && typeof p === 'object' && typeof (p as { text?: unknown }).text === 'string'
              ? (p as { text: string }).text
              : ''
        )
        .join('')
      return { done: false, delta: joined }
    }
    return { done: false, delta: '' }
  } catch {
    return { done: false, delta: '' }
  }
}

export interface OpenAIChatRequestSpec {
  url: string
  headers: Record<string, string>
  body: string
}

export function buildOpenAIChatRequest(opts: {
  baseUrl: string
  model: string
  apiKey?: string | null
  messages: readonly CustomChatMessage[]
  context?: CustomChatContext | null
  systemPrompt?: string
  maxTokens?: number
  temperature?: number
  stream?: boolean
}): OpenAIChatRequestSpec {
  const url = buildOpenAIEndpoint(opts.baseUrl, 'chat/completions')
  const model = sanitizeOpenAIModel(opts.model)
  if (!model) {
    throw new Error('Invalid model name')
  }

  const headers: Record<string, string> = {
    'content-type': 'application/json; charset=utf-8'
  }
  const cleanKey = sanitizeOpenAIApiKey(opts.apiKey)
  if (cleanKey) {
    headers.authorization = `Bearer ${cleanKey}`
  }

  const systemText =
    opts.systemPrompt?.trim() ||
    pickLang(
      'Sen Nitorel Surf tarayıcısının yardımcı yan sohbet asistanısın. Kullanıcının dilinde açık, özlü ve doğru yanıtlar ver.',
      'You are the helpful side-panel assistant inside Nitorel Surf browser. Reply clearly, concisely, and accurately in the user’s language.'
    )

  const apiMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: systemText }
  ]

  const trimmedHistory = opts.messages
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .map((m) => ({
      role: m.role,
      content: m.content.trim().slice(0, MAX_CUSTOM_CHAT_MESSAGE_CHARS)
    }))
    .filter((m) => m.content.length > 0)
    .slice(-MAX_CUSTOM_CHAT_HISTORY_MESSAGES)

  if (opts.context && typeof opts.context.text === 'string' && opts.context.text.trim()) {
    const cleanContext = opts.context.text.trim().slice(0, MAX_CUSTOM_CHAT_CONTEXT_CHARS)
    const contextHeader =
      opts.context.kind === 'selection'
        ? pickLang('Kullanıcının seçtiği metin:', 'Text selected by the user:')
        : opts.context.kind === 'multi-tab'
          ? pickLang(
              'Kullanıcının karşılaştırmak/sentezlemek için seçtiği açık sekmeler:',
              'Open tabs selected by the user for synthesis/comparison:'
            )
          : pickLang('Kullanıcının açık sekmesindeki sayfa içeriği:', 'Active tab page content:')
    const titleLine = opts.context.title?.trim()
      ? `\n${pickLang('Başlık:', 'Title:')} ${opts.context.title.trim().slice(0, 200)}`
      : ''
    apiMessages.push({
      role: 'user',
      content: `${contextHeader}${titleLine}\n\n${cleanContext}`
    })
  }

  for (const msg of trimmedHistory) {
    apiMessages.push(msg)
  }

  return {
    url,
    headers,
    body: JSON.stringify({
      model,
      messages: apiMessages,
      temperature: opts.temperature ?? 0.35,
      max_tokens: opts.maxTokens ?? 1024,
      stream: Boolean(opts.stream)
    })
  }
}

export function parseOpenAIChatResponse(json: unknown): string | null {
  if (!json || typeof json !== 'object') return null
  const choices = (json as { choices?: unknown }).choices
  if (!Array.isArray(choices) || choices.length === 0) return null
  const first = choices[0] as {
    message?: { content?: unknown }
    text?: unknown
  }
  const content = first?.message?.content
  if (typeof content === 'string') {
    const trimmed = content.trim()
    return trimmed || null
  }
  if (Array.isArray(content)) {
    const joined = content
      .map((part) => {
        if (typeof part === 'string') return part
        if (
          part &&
          typeof part === 'object' &&
          typeof (part as { text?: unknown }).text === 'string'
        ) {
          return (part as { text: string }).text
        }
        return ''
      })
      .join('')
      .trim()
    return joined || null
  }
  if (typeof first?.text === 'string' && first.text.trim()) {
    return first.text.trim()
  }
  return null
}

export function parseOpenAIModelsResponse(json: unknown): string[] {
  if (!json || typeof json !== 'object') return []
  const data =
    (json as { data?: unknown; models?: unknown }).data ?? (json as { models?: unknown }).models
  if (!Array.isArray(data)) return []
  const ids = new Set<string>()
  for (const item of data) {
    if (!item || typeof item !== 'object') continue
    const rec = item as { id?: unknown; name?: unknown }
    const id = sanitizeOpenAIModel(rec.id ?? rec.name)
    if (id) ids.add(id)
    if (ids.size >= 200) break
  }
  return [...ids].sort((a, b) => a.localeCompare(b))
}

export function formatOpenAIHttpError(status: number, detail?: string): string {
  if (status === 401 || status === 403) {
    return pickLang(
      'OpenAI uyumlu sunucu yetkisiz yanıt verdi (HTTP ' + status + '). API anahtarını kontrol et.',
      'OpenAI-compatible server returned unauthorized (HTTP ' + status + '). Check your API key.'
    )
  }
  if (status === 404) {
    return pickLang(
      'Sunucu veya model bulunamadı (HTTP 404). Temel URL ve model adını kontrol et.',
      'Endpoint or model not found (HTTP 404). Check the Base URL and model name.'
    )
  }
  if (status === 429) {
    return pickLang(
      'Sunucu istek sınırına ulaşıldı (HTTP 429). Biraz sonra tekrar dene.',
      'Server rate limit reached (HTTP 429). Please try again shortly.'
    )
  }
  if (status >= 500) {
    return pickLang(
      `Sunucu geçici olarak yanıt veremedi (HTTP ${status}).`,
      `Server temporarily failed to respond (HTTP ${status}).`
    )
  }
  const cleanDetail = typeof detail === 'string' ? detail.trim().slice(0, 140) : ''
  return cleanDetail
    ? pickLang(
        `Sunucu hatası (HTTP ${status}): ${cleanDetail}`,
        `Server error (HTTP ${status}): ${cleanDetail}`
      )
    : pickLang(`Sunucu hatası (HTTP ${status}).`, `Server error (HTTP ${status}).`)
}
