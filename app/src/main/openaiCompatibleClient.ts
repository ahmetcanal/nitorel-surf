import { app, safeStorage, session } from 'electron'
import { promises as fs } from 'fs'
import path from 'path'
import { pickLang } from '@deta/utils/i18n'
import { getUserConfig, updateUserConfigSettings } from './config'
import { normalizeElectronUserAgent } from './userAgent'
import {
  buildOpenAIChatRequest,
  buildOpenAIEndpoint,
  formatOpenAIHttpError,
  parseOpenAIChatResponse,
  parseOpenAIModelsResponse,
  parseOpenAISseLine,
  sanitizeAiProfileId,
  sanitizeAiProfileName,
  sanitizeOpenAIApiKey,
  sanitizeOpenAIBaseUrl,
  sanitizeOpenAIModel,
  type CustomChatContext,
  type CustomChatMessage
} from './openaiCompatiblePolicy'

const OPENAI_KEY_FILE = 'nitorel-openai-key.bin'
const OPENAI_PROFILE_KEYS_FILE = 'nitorel-openai-profile-keys.bin'
const CHAT_TIMEOUT_MS = 60_000
const MODELS_TIMEOUT_MS = 12_000

let aiSession: Electron.Session | null = null
let cachedApiKey: string | null | undefined
let cachedProfileKeys: Record<string, string> | null = null

export type StoredAiProfileView = {
  id: string
  name: string
  baseUrl: string
  model: string
  hasApiKey: boolean
}

function keyFilePath(): string {
  return path.join(app.getPath('userData'), OPENAI_KEY_FILE)
}

function profileKeysFilePath(): string {
  return path.join(app.getPath('userData'), OPENAI_PROFILE_KEYS_FILE)
}

async function loadProfileKeysMap(): Promise<Record<string, string>> {
  if (cachedProfileKeys) return cachedProfileKeys
  try {
    const raw = await fs.readFile(profileKeysFilePath())
    const text = raw[0] === 0x7b ? raw.toString('utf8') : safeStorage.decryptString(raw)
    const parsed = JSON.parse(text) as Record<string, unknown>
    const out: Record<string, string> = {}
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        const cleanId = sanitizeAiProfileId(k)
        const cleanKey = sanitizeOpenAIApiKey(v)
        if (cleanId && cleanKey) out[cleanId] = cleanKey
      }
    }
    cachedProfileKeys = out
  } catch {
    cachedProfileKeys = {}
  }
  return cachedProfileKeys
}

async function saveProfileKeysMap(map: Record<string, string>): Promise<void> {
  cachedProfileKeys = map
  const file = profileKeysFilePath()
  if (Object.keys(map).length === 0) {
    await fs.rm(file, { force: true })
    return
  }
  const payload = JSON.stringify(map)
  const data = safeStorage.isEncryptionAvailable()
    ? safeStorage.encryptString(payload)
    : Buffer.from(payload, 'utf8')
  const tmp = `${file}.${process.pid}.tmp`
  await fs.writeFile(tmp, data, { mode: 0o600 })
  await fs.rename(tmp, file)
}

export async function loadActiveProfileApiKey(profileId?: string): Promise<string | null> {
  const settings = getUserConfig().settings
  const targetId = sanitizeAiProfileId(profileId ?? settings.ai_active_profile_id ?? '')
  if (targetId) {
    const map = await loadProfileKeysMap()
    if (map[targetId]) return map[targetId]
  }
  return loadOpenAIApiKey()
}

function getAiSession(): Electron.Session {
  if (!aiSession) {
    aiSession = session.fromPartition('nitorel-ai-custom', { cache: false })
    aiSession.setUserAgent(normalizeElectronUserAgent(aiSession.getUserAgent(), false))
    aiSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))
  }
  return aiSession
}

export async function loadOpenAIApiKey(): Promise<string | null> {
  if (cachedApiKey !== undefined) return cachedApiKey
  try {
    const raw = await fs.readFile(keyFilePath())
    const text = raw[0] === 0x7b ? raw.toString('utf8') : safeStorage.decryptString(raw)
    const parsed = JSON.parse(text) as { apiKey?: unknown }
    cachedApiKey = sanitizeOpenAIApiKey(parsed.apiKey)
  } catch {
    cachedApiKey = null
  }
  return cachedApiKey
}

async function writeOpenAIApiKey(cleanKey: string | null): Promise<void> {
  cachedApiKey = cleanKey
  const file = keyFilePath()
  if (!cleanKey) {
    await fs.rm(file, { force: true })
    return
  }
  const payload = JSON.stringify({ apiKey: cleanKey })
  const data = safeStorage.isEncryptionAvailable()
    ? safeStorage.encryptString(payload)
    : Buffer.from(payload, 'utf8')
  const tmp = `${file}.${process.pid}.tmp`
  await fs.writeFile(tmp, data, { mode: 0o600 })
  await fs.rename(tmp, file)
}

export async function getOpenAICompatibleStatus(): Promise<{
  provider: 'default' | 'gemini' | 'openai-compatible'
  baseUrl: string
  model: string
  hasApiKey: boolean
  activeProfileId: string
  profiles: StoredAiProfileView[]
}> {
  const settings = getUserConfig().settings
  const keyMap = await loadProfileKeysMap()
  const rawProfiles = Array.isArray(settings.ai_profiles) ? settings.ai_profiles : []
  const profiles: StoredAiProfileView[] = rawProfiles
    .filter((p) => p && typeof p.id === 'string' && typeof p.baseUrl === 'string')
    .map((p) => ({
      id: p.id,
      name: p.name || p.model,
      baseUrl: p.baseUrl,
      model: p.model,
      hasApiKey: Boolean(keyMap[p.id])
    }))
  const activeProfileId =
    typeof settings.ai_active_profile_id === 'string' ? settings.ai_active_profile_id : ''
  const activeProfile = profiles.find((p) => p.id === activeProfileId)
  const key = activeProfile
    ? (keyMap[activeProfile.id] ?? (await loadOpenAIApiKey()))
    : await loadOpenAIApiKey()
  const provider =
    settings.ai_provider === 'openai-compatible' || settings.ai_provider === 'gemini'
      ? settings.ai_provider
      : 'default'
  return {
    provider,
    baseUrl:
      activeProfile?.baseUrl ||
      (typeof settings.ai_openai_base_url === 'string' ? settings.ai_openai_base_url : ''),
    model:
      activeProfile?.model ||
      (typeof settings.ai_openai_model === 'string' ? settings.ai_openai_model : ''),
    hasApiKey: Boolean(key),
    activeProfileId,
    profiles
  }
}

export async function upsertAiProfile(input: {
  id?: string
  name: string
  baseUrl: string
  model: string
  apiKey?: string
  clearApiKey?: boolean
  activate?: boolean
}): Promise<{
  ok: boolean
  error?: string
  profile?: StoredAiProfileView
  status?: Awaited<ReturnType<typeof getOpenAICompatibleStatus>>
}> {
  const cleanName = sanitizeAiProfileName(input.name)
  const cleanBase = sanitizeOpenAIBaseUrl(input.baseUrl)
  const cleanModel = sanitizeOpenAIModel(input.model)
  if (!cleanName) {
    return {
      ok: false,
      error: pickLang('Profil adı gir.', 'Enter a profile name.')
    }
  }
  if (!cleanBase) {
    return {
      ok: false,
      error: pickLang(
        'Geçerli bir sunucu adresi gir (lokal http://localhost:11434/v1 veya uzak https://...).',
        'Enter a valid server URL (local http://localhost:11434/v1 or remote https://...).'
      )
    }
  }
  if (!cleanModel) {
    return {
      ok: false,
      error: pickLang('Geçerli bir model adı gir.', 'Enter a valid model name.')
    }
  }

  const settings = getUserConfig().settings
  const existing = Array.isArray(settings.ai_profiles) ? [...settings.ai_profiles] : []
  const id =
    sanitizeAiProfileId(input.id) ||
    `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`

  const idx = existing.findIndex((p) => p.id === id)
  const nextEntry = { id, name: cleanName, baseUrl: cleanBase, model: cleanModel }
  if (idx >= 0) {
    existing[idx] = nextEntry
  } else {
    existing.push(nextEntry)
  }

  const keyMap = { ...(await loadProfileKeysMap()) }
  if (input.clearApiKey) {
    delete keyMap[id]
  } else if (typeof input.apiKey === 'string' && input.apiKey.trim()) {
    const cleanKey = sanitizeOpenAIApiKey(input.apiKey)
    if (!cleanKey) {
      return {
        ok: false,
        error: pickLang(
          'API anahtarı geçersiz karakterler içeriyor.',
          'API key contains invalid characters.'
        )
      }
    }
    keyMap[id] = cleanKey
  }
  await saveProfileKeysMap(keyMap)

  const shouldActivate = input.activate !== false || existing.length === 1
  const patch: Record<string, unknown> = { ai_profiles: existing.slice(0, 12) }
  if (shouldActivate) {
    patch.ai_active_profile_id = id
    patch.ai_openai_base_url = cleanBase
    patch.ai_openai_model = cleanModel
    patch.ai_provider = 'openai-compatible'
  }
  updateUserConfigSettings(patch)

  const status = await getOpenAICompatibleStatus()
  return {
    ok: true,
    profile: { ...nextEntry, hasApiKey: Boolean(keyMap[id]) },
    status
  }
}

export async function activateAiProfile(profileId: string): Promise<{
  ok: boolean
  error?: string
  status?: Awaited<ReturnType<typeof getOpenAICompatibleStatus>>
}> {
  const cleanId = sanitizeAiProfileId(profileId)
  if (!cleanId) {
    return { ok: false, error: pickLang('Geçersiz profil kimliği.', 'Invalid profile ID.') }
  }
  const settings = getUserConfig().settings
  const existing = Array.isArray(settings.ai_profiles) ? settings.ai_profiles : []
  const found = existing.find((p) => p.id === cleanId)
  if (!found) {
    return { ok: false, error: pickLang('Profil bulunamadı.', 'Profile not found.') }
  }
  updateUserConfigSettings({
    ai_active_profile_id: found.id,
    ai_openai_base_url: found.baseUrl,
    ai_openai_model: found.model,
    ai_provider: 'openai-compatible'
  })
  return { ok: true, status: await getOpenAICompatibleStatus() }
}

export async function deleteAiProfile(profileId: string): Promise<{
  ok: boolean
  status: Awaited<ReturnType<typeof getOpenAICompatibleStatus>>
}> {
  const cleanId = sanitizeAiProfileId(profileId)
  const settings = getUserConfig().settings
  const existing = Array.isArray(settings.ai_profiles) ? settings.ai_profiles : []
  const remaining = cleanId ? existing.filter((p) => p.id !== cleanId) : existing

  if (cleanId) {
    const keyMap = { ...(await loadProfileKeysMap()) }
    if (cleanId in keyMap) {
      delete keyMap[cleanId]
      await saveProfileKeysMap(keyMap)
    }
  }

  const patch: Record<string, unknown> = { ai_profiles: remaining }
  if (cleanId && settings.ai_active_profile_id === cleanId) {
    const fallback = remaining[0]
    patch.ai_active_profile_id = fallback?.id ?? ''
    if (fallback) {
      patch.ai_openai_base_url = fallback.baseUrl
      patch.ai_openai_model = fallback.model
    }
  }
  updateUserConfigSettings(patch)
  return { ok: true, status: await getOpenAICompatibleStatus() }
}

export async function saveOpenAICompatibleConfig(input: {
  provider?: 'default' | 'gemini' | 'openai-compatible'
  baseUrl?: string
  model?: string
  apiKey?: string
  clearApiKey?: boolean
}): Promise<{
  ok: boolean
  error?: string
  status?: Awaited<ReturnType<typeof getOpenAICompatibleStatus>>
}> {
  const patch: Record<string, unknown> = {}

  if (
    input.provider === 'default' ||
    input.provider === 'gemini' ||
    input.provider === 'openai-compatible'
  ) {
    patch.ai_provider = input.provider
  }

  if (typeof input.baseUrl === 'string') {
    const trimmed = input.baseUrl.trim()
    if (!trimmed) {
      patch.ai_openai_base_url = ''
    } else {
      const clean = sanitizeOpenAIBaseUrl(trimmed)
      if (!clean) {
        return {
          ok: false,
          error: pickLang(
            'Geçerli bir sunucu adresi gir (lokal http://localhost:11434/v1 veya uzak https://...).',
            'Enter a valid server URL (local http://localhost:11434/v1 or remote https://...).'
          )
        }
      }
      patch.ai_openai_base_url = clean
    }
  }

  if (typeof input.model === 'string') {
    const trimmed = input.model.trim()
    if (!trimmed) {
      patch.ai_openai_model = ''
    } else {
      const cleanModel = sanitizeOpenAIModel(trimmed)
      if (!cleanModel) {
        return {
          ok: false,
          error: pickLang('Geçerli bir model adı gir.', 'Enter a valid model name.')
        }
      }
      patch.ai_openai_model = cleanModel
    }
  }

  if (input.clearApiKey) {
    await writeOpenAIApiKey(null)
  } else if (typeof input.apiKey === 'string' && input.apiKey.trim()) {
    const cleanKey = sanitizeOpenAIApiKey(input.apiKey)
    if (!cleanKey) {
      return {
        ok: false,
        error: pickLang(
          'API anahtarı geçersiz karakterler içeriyor.',
          'API key contains invalid characters.'
        )
      }
    }
    await writeOpenAIApiKey(cleanKey)
  }

  if (Object.keys(patch).length > 0) {
    updateUserConfigSettings(patch)
  }

  return { ok: true, status: await getOpenAICompatibleStatus() }
}

export async function fetchOpenAICompatibleModels(override?: {
  baseUrl?: string
  apiKey?: string
}): Promise<{ ok: boolean; models: string[]; error?: string }> {
  const settings = getUserConfig().settings
  const rawBase = override?.baseUrl?.trim() || settings.ai_openai_base_url || ''
  const cleanBase = sanitizeOpenAIBaseUrl(rawBase)
  if (!cleanBase) {
    return {
      ok: false,
      models: [],
      error: pickLang(
        'Önce geçerli bir sunucu adresi gir (ör. http://localhost:11434/v1).',
        'Enter a valid server URL first (e.g. http://localhost:11434/v1).'
      )
    }
  }

  const key =
    override?.apiKey && override.apiKey.trim()
      ? sanitizeOpenAIApiKey(override.apiKey)
      : await loadOpenAIApiKey()

  const url = buildOpenAIEndpoint(cleanBase, 'models')
  const headers: Record<string, string> = { accept: 'application/json' }
  if (key) headers.authorization = `Bearer ${key}`

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), MODELS_TIMEOUT_MS)
  try {
    const res = await getAiSession().fetch(url, {
      method: 'GET',
      credentials: 'omit',
      redirect: 'error',
      headers,
      signal: controller.signal
    })
    if (!res.ok) {
      await res.body?.cancel().catch(() => {})
      return { ok: false, models: [], error: formatOpenAIHttpError(res.status) }
    }
    const json: unknown = await res.json()
    const models = parseOpenAIModelsResponse(json)
    return { ok: true, models }
  } catch {
    return {
      ok: false,
      models: [],
      error: pickLang(
        'Sunucuya bağlanılamadı. Sunucunun çalıştığından ve adresin doğru olduğundan emin ol.',
        'Could not connect to the server. Make sure it is running and the URL is correct.'
      )
    }
  } finally {
    clearTimeout(timer)
  }
}

export async function requestOpenAICompatibleChat(input: {
  messages: readonly CustomChatMessage[]
  context?: CustomChatContext | null
  systemPrompt?: string
  maxTokens?: number
  temperature?: number
  overrideBaseUrl?: string
  overrideModel?: string
  overrideApiKey?: string
}): Promise<{ ok: true; answer: string; model: string } | { ok: false; error: string }> {
  const settings = getUserConfig().settings
  const cleanBase = sanitizeOpenAIBaseUrl(
    input.overrideBaseUrl?.trim() || settings.ai_openai_base_url || ''
  )
  if (!cleanBase) {
    return {
      ok: false,
      error: pickLang(
        'OpenAI uyumlu sunucu adresi ayarlanmadı. Ayarlar → Genel bölümünden ekle.',
        'OpenAI-compatible server URL is not configured. Add it in Settings → General.'
      )
    }
  }

  const cleanModel = sanitizeOpenAIModel(
    input.overrideModel?.trim() || settings.ai_openai_model || ''
  )
  if (!cleanModel) {
    return {
      ok: false,
      error: pickLang(
        'Model adı ayarlanmadı. Ayarlar → Genel bölümünden model seç veya yaz.',
        'Model name is not configured. Pick or enter a model in Settings → General.'
      )
    }
  }

  const apiKey =
    input.overrideApiKey && input.overrideApiKey.trim()
      ? sanitizeOpenAIApiKey(input.overrideApiKey)
      : await loadActiveProfileApiKey()

  const spec = buildOpenAIChatRequest({
    baseUrl: cleanBase,
    model: cleanModel,
    apiKey,
    messages: input.messages,
    context: input.context,
    systemPrompt: input.systemPrompt,
    maxTokens: input.maxTokens,
    temperature: input.temperature
  })

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), CHAT_TIMEOUT_MS)
  try {
    const res = await getAiSession().fetch(spec.url, {
      method: 'POST',
      credentials: 'omit',
      redirect: 'error',
      headers: spec.headers,
      body: spec.body,
      signal: controller.signal
    })
    if (!res.ok) {
      let detail = ''
      try {
        const errJson = (await res.json()) as { error?: { message?: unknown } }
        if (typeof errJson?.error?.message === 'string') detail = errJson.error.message
      } catch {
        // ignore body parse failure
      }
      return { ok: false, error: formatOpenAIHttpError(res.status, detail) }
    }
    const json: unknown = await res.json()
    const answer = parseOpenAIChatResponse(json)
    if (!answer) {
      return {
        ok: false,
        error: pickLang('Sunucu boş bir yanıt döndürdü.', 'Server returned an empty response.')
      }
    }
    return { ok: true, answer, model: cleanModel }
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError'
    return {
      ok: false,
      error: isAbort
        ? pickLang(
            'İstek zaman aşımına uğradı. Daha hızlı bir model deneyebilirsin.',
            'Request timed out. You can try a faster model.'
          )
        : pickLang(
            'OpenAI uyumlu sunucuya bağlanılamadı. Sunucunun çalıştığından emin ol.',
            'Could not reach the OpenAI-compatible server. Make sure it is running.'
          )
    }
  } finally {
    clearTimeout(timer)
  }
}

export async function testOpenAICompatibleConnection(override?: {
  baseUrl?: string
  model?: string
  apiKey?: string
}): Promise<{ ok: boolean; models: string[]; message: string }> {
  const listed = await fetchOpenAICompatibleModels(override)
  if (listed.ok) {
    const count = listed.models.length
    return {
      ok: true,
      models: listed.models,
      message:
        count > 0
          ? pickLang(
              `Bağlantı başarılı · ${count} model bulundu.`,
              `Connection successful · ${count} models found.`
            )
          : pickLang(
              'Sunucuya bağlanıldı (model listesi boş döndü; model adını elle yazabilirsin).',
              'Connected to server (model list was empty; you can enter the model name manually).'
            )
    }
  }

  // Some lightweight gateways only expose /chat/completions and not /models.
  if (override?.model?.trim() || getUserConfig().settings.ai_openai_model) {
    const probe = await requestOpenAICompatibleChat({
      messages: [{ role: 'user', content: 'OK' }],
      maxTokens: 8,
      temperature: 0,
      overrideBaseUrl: override?.baseUrl,
      overrideModel: override?.model,
      overrideApiKey: override?.apiKey
    })
    if (probe.ok) {
      return {
        ok: true,
        models: [],
        message: pickLang(
          `Bağlantı başarılı · ${probe.model} yanıt verdi.`,
          `Connection successful · ${probe.model} responded.`
        )
      }
    }
    return { ok: false, models: [], message: probe.error }
  }

  return {
    ok: false,
    models: [],
    message: listed.error || pickLang('Bağlantı başarısız.', 'Connection failed.')
  }
}

/**
 * Streams an OpenAI-compatible chat completion via SSE (`stream: true`), invoking `onChunk`
 * as tokens arrive. Falls back gracefully if the server replies with non-streaming JSON.
 */
export async function streamOpenAICompatibleChat(
  input: {
    messages: readonly CustomChatMessage[]
    context?: CustomChatContext | null
    systemPrompt?: string
    maxTokens?: number
    temperature?: number
    profileId?: string
    overrideBaseUrl?: string
    overrideModel?: string
    overrideApiKey?: string
  },
  hooks: {
    onChunk: (delta: string) => void
    signal?: AbortSignal
  }
): Promise<{ ok: true; answer: string; model: string } | { ok: false; error: string }> {
  const settings = getUserConfig().settings
  const profile = input.profileId
    ? (settings.ai_profiles ?? []).find((p) => p.id === input.profileId)
    : (settings.ai_profiles ?? []).find((p) => p.id === settings.ai_active_profile_id)

  const cleanBase = sanitizeOpenAIBaseUrl(
    input.overrideBaseUrl?.trim() || profile?.baseUrl || settings.ai_openai_base_url || ''
  )
  if (!cleanBase) {
    return {
      ok: false,
      error: pickLang(
        'OpenAI uyumlu sunucu adresi ayarlanmadı. Ayarlar → Genel bölümünden ekle.',
        'OpenAI-compatible server URL is not configured. Add it in Settings → General.'
      )
    }
  }

  const cleanModel = sanitizeOpenAIModel(
    input.overrideModel?.trim() || profile?.model || settings.ai_openai_model || ''
  )
  if (!cleanModel) {
    return {
      ok: false,
      error: pickLang(
        'Model adı ayarlanmadı. Ayarlar → Genel bölümünden model seç veya yaz.',
        'Model name is not configured. Pick or enter a model in Settings → General.'
      )
    }
  }

  const apiKey =
    input.overrideApiKey && input.overrideApiKey.trim()
      ? sanitizeOpenAIApiKey(input.overrideApiKey)
      : await loadActiveProfileApiKey(profile?.id)

  const spec = buildOpenAIChatRequest({
    baseUrl: cleanBase,
    model: cleanModel,
    apiKey,
    messages: input.messages,
    context: input.context,
    systemPrompt: input.systemPrompt,
    maxTokens: input.maxTokens,
    temperature: input.temperature,
    stream: true
  })

  const controller = new AbortController()
  const onExternalAbort = () => controller.abort()
  hooks.signal?.addEventListener('abort', onExternalAbort, { once: true })
  const timer = setTimeout(() => controller.abort(), CHAT_TIMEOUT_MS)

  try {
    const res = await getAiSession().fetch(spec.url, {
      method: 'POST',
      credentials: 'omit',
      redirect: 'error',
      headers: { ...spec.headers, accept: 'text/event-stream, application/json' },
      body: spec.body,
      signal: controller.signal
    })
    if (!res.ok) {
      let detail = ''
      try {
        const errJson = (await res.json()) as { error?: { message?: unknown } }
        if (typeof errJson?.error?.message === 'string') detail = errJson.error.message
      } catch {
        // ignore body parse failure
      }
      return { ok: false, error: formatOpenAIHttpError(res.status, detail) }
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase()
    if (!res.body || contentType.includes('application/json')) {
      const json: unknown = await res.json()
      const answer = parseOpenAIChatResponse(json)
      if (!answer) {
        return {
          ok: false,
          error: pickLang('Sunucu boş bir yanıt döndürdü.', 'Server returned an empty response.')
        }
      }
      hooks.onChunk(answer)
      return { ok: true, answer, model: cleanModel }
    }

    const reader = res.body.getReader()
    const decoder = new TextDecoder('utf-8')
    let buffer = ''
    let full = ''
    let done = false

    while (!done) {
      const { value, done: streamDone } = await reader.read()
      if (streamDone) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        const parsed = parseOpenAISseLine(line)
        if (parsed.delta) {
          full += parsed.delta
          hooks.onChunk(parsed.delta)
        }
        if (parsed.done) {
          done = true
          break
        }
      }
    }

    if (buffer.trim()) {
      const parsed = parseOpenAISseLine(buffer)
      if (parsed.delta) {
        full += parsed.delta
        hooks.onChunk(parsed.delta)
      }
    }

    const trimmed = full.trim()
    if (!trimmed) {
      return {
        ok: false,
        error: pickLang('Sunucu boş bir yanıt döndürdü.', 'Server returned an empty response.')
      }
    }
    return { ok: true, answer: trimmed, model: cleanModel }
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError'
    return {
      ok: false,
      error: isAbort
        ? pickLang('İstek durduruldu veya zaman aşımına uğradı.', 'Request aborted or timed out.')
        : pickLang(
            'OpenAI uyumlu sunucuya bağlanılamadı. Sunucunun çalıştığından emin ol.',
            'Could not reach the OpenAI-compatible server. Make sure it is running.'
          )
    }
  } finally {
    clearTimeout(timer)
    hooks.signal?.removeEventListener('abort', onExternalAbort)
  }
}
