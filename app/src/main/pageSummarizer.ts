import { app, safeStorage, session, type WebContents } from 'electron'
import { promises as fs } from 'fs'
import path from 'path'
import { pickLang } from '@deta/utils/i18n'
import defuddleSource from './vendor/defuddle.full.js?raw'
import { getUserConfig } from './config'
import { requestOpenAICompatibleChat } from './openaiCompatibleClient'
import { sanitizeOpenAIBaseUrl, sanitizeOpenAIModel } from './openaiCompatiblePolicy'
import { normalizeElectronUserAgent } from './userAgent'
import {
  GEMINI_DEFAULT_MODEL,
  GEMINI_FALLBACK_MODEL,
  MAX_SUMMARY_INPUT_CHARS,
  buildGeminiSummarizeRequest,
  buildLocalExtractiveSummary,
  formatGeminiHttpError,
  parseGeminiResponse,
  sanitizeGeminiApiKey
} from './pageSummarizerPolicy'

const SUMMARY_WORLD_ID = 1103
const SUMMARY_TIMEOUT_MS = 22_000
const GEMINI_KEY_FILE = 'nitorel-ai-key.bin'

let summarizeSession: Electron.Session | null = null
let cachedApiKey: string | null | undefined

function keyFilePath(): string {
  return path.join(app.getPath('userData'), GEMINI_KEY_FILE)
}

function getSummarizeSession(): Electron.Session {
  if (!summarizeSession) {
    summarizeSession = session.fromPartition('nitorel-summarize', { cache: false })
    summarizeSession.setUserAgent(
      normalizeElectronUserAgent(summarizeSession.getUserAgent(), false)
    )
    summarizeSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))
  }
  return summarizeSession
}

async function loadGeminiApiKey(): Promise<string | null> {
  if (cachedApiKey !== undefined) return cachedApiKey
  try {
    const raw = await fs.readFile(keyFilePath())
    const text =
      raw[0] === 0x7b /* '{' plain */ ? raw.toString('utf8') : safeStorage.decryptString(raw)
    const parsed = JSON.parse(text) as { geminiApiKey?: unknown }
    cachedApiKey = sanitizeGeminiApiKey(parsed.geminiApiKey)
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      cachedApiKey = null
    } else {
      cachedApiKey = null
    }
  }
  return cachedApiKey
}

export async function getGeminiKeyStatus(): Promise<{ configured: boolean; model: string }> {
  const key = await loadGeminiApiKey()
  return { configured: Boolean(key), model: GEMINI_DEFAULT_MODEL }
}

export async function saveGeminiApiKey(rawKey: string): Promise<{ ok: boolean; error?: string }> {
  const clean = sanitizeGeminiApiKey(rawKey)
  if (!clean) {
    return {
      ok: false,
      error: pickLang('Geçerli bir Gemini API anahtarı girin.', 'Enter a valid Gemini API key.')
    }
  }
  const payload = JSON.stringify({ geminiApiKey: clean })
  const data = safeStorage.isEncryptionAvailable()
    ? safeStorage.encryptString(payload)
    : Buffer.from(payload, 'utf8')
  const file = keyFilePath()
  const tmp = `${file}.${process.pid}.tmp`
  await fs.writeFile(tmp, data, { mode: 0o600 })
  await fs.rename(tmp, file)
  cachedApiKey = clean
  return { ok: true }
}

export async function clearGeminiApiKey(): Promise<{ ok: boolean }> {
  cachedApiKey = null
  await fs.rm(keyFilePath(), { force: true })
  return { ok: true }
}

interface ExtractedPageContent {
  title: string
  url: string
  content: string
  headings: string[]
}

async function extractPageContent(contents: WebContents): Promise<ExtractedPageContent | null> {
  if (!contents || contents.isDestroyed()) return null
  const script = `(() => {
    try {
      if (typeof globalThis.Defuddle !== 'function') {
        ${defuddleSource}
      }
      let title = (document.title || '').trim();
      let content = '';
      if (typeof globalThis.Defuddle === 'function') {
        const parsed = new globalThis.Defuddle(document, { url: location.href }).parse();
        if (parsed && typeof parsed.title === 'string' && parsed.title.trim()) {
          title = parsed.title.trim();
        }
        if (parsed && typeof parsed.content === 'string') {
          const doc = new DOMParser().parseFromString(parsed.content, 'text/html');
          content = (doc.body?.textContent || '').replace(/\\s+/g, ' ').trim();
        }
      }
      if (content.length < 320 && document.body) {
        const clone = document.body.cloneNode(true);
        clone.querySelectorAll('script,style,noscript,svg,nav,footer,iframe').forEach((el) => el.remove());
        const fallback = (clone.innerText || clone.textContent || '').replace(/\\s+/g, ' ').trim();
        if (fallback.length > content.length) content = fallback;
      }
      const headings = Array.from(document.querySelectorAll('h1, h2, h3'))
        .map((el) => (el.textContent || '').replace(/\\s+/g, ' ').trim())
        .filter((t) => t.length >= 3 && t.length <= 100)
        .slice(0, 8);
      return {
        title,
        url: location.href,
        content: content.slice(0, ${MAX_SUMMARY_INPUT_CHARS}),
        headings
      };
    } catch {
      return null;
    }
  })()`

  try {
    return (await contents.executeJavaScriptInIsolatedWorld(SUMMARY_WORLD_ID, [
      { code: script }
    ])) as ExtractedPageContent | null
  } catch {
    return null
  }
}

async function showSummaryOverlay(
  contents: WebContents,
  payload: {
    title: string
    summary: string
    badge: string
    loading?: boolean
    hint?: string
    error?: string
  }
): Promise<void> {
  if (!contents || contents.isDestroyed()) return
  const dataJson = JSON.stringify({
    ...payload,
    labels: {
      headTitle: pickLang('Nitorel Sayfa Özeti', 'Nitorel Page Summary'),
      defaultBadge: pickLang('Özet', 'Summary'),
      loadingText: pickLang('Sayfa okunuyor ve özetleniyor…', 'Reading and summarizing page…'),
      copy: pickLang('Kopyala', 'Copy'),
      copied: pickLang('Kopyalandı', 'Copied'),
      copyFailed: pickLang('Kopyalanamadı', 'Copy failed'),
      close: pickLang('Kapat (Esc)', 'Close (Esc)')
    }
  })
  const script = `(() => {
    const ID = 'nitorel-surf-summary-card';
    const prev = document.getElementById(ID);
    if (prev) prev.remove();

    const data = ${dataJson};
    const host = document.createElement('div');
    host.id = ID;
    host.style.cssText = 'display:block;position:fixed;right:18px;bottom:18px;z-index:2147483647;max-width:480px;width:calc(100vw - 36px);pointer-events:auto;';
    const shadow = host.attachShadow({ mode: 'closed' });

    const style = document.createElement('style');
    style.textContent = \`
      :host { all: initial; display: block; position: fixed; right: 18px; bottom: 18px; z-index: 2147483647; max-width: 480px; width: calc(100vw - 36px); pointer-events: auto; }
      .card {
        font-family: Inter, system-ui, -apple-system, sans-serif;
        background: #fbf6ec;
        color: #1b1712;
        border: 1.5px solid #1b1712;
        border-radius: 14px;
        box-shadow: 0 18px 46px rgba(0, 0, 0, 0.28);
        padding: 14px 16px;
        display: grid;
        gap: 10px;
      }
      @media (prefers-color-scheme: dark) {
        .card {
          background: #211e1b;
          color: #f4eee3;
          border-color: rgba(244, 238, 227, 0.25);
        }
        .hint {
          background: rgba(242, 196, 141, 0.12);
          border-color: rgba(242, 196, 141, 0.28);
        }
      }
      .head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 12px;
        font-weight: 700;
      }
      .badge {
        font-size: 11px;
        font-weight: 600;
        padding: 2px 8px;
        border-radius: 999px;
        background: rgba(201, 133, 62, 0.18);
        color: inherit;
      }
      .title {
        margin: 0;
        font-size: 13px;
        font-weight: 600;
        opacity: 0.78;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .body {
        margin: 0;
        font-size: 13.5px;
        line-height: 1.58;
        white-space: pre-wrap;
        max-height: 320px;
        overflow-y: auto;
      }
      .error {
        margin: 0;
        font-size: 13px;
        color: #dc2626;
      }
      .hint {
        margin: 0;
        padding: 8px 10px;
        border-radius: 9px;
        border: 1px solid rgba(201, 133, 62, 0.35);
        background: rgba(242, 196, 141, 0.22);
        font-size: 12px;
        line-height: 1.45;
      }
      .actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 8px;
      }
      button {
        padding: 5px 11px;
        border-radius: 8px;
        border: 1px solid rgba(128, 128, 128, 0.35);
        background: transparent;
        color: inherit;
        font: inherit;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }
      button:hover {
        border-color: #c9853e;
      }
    \`;

    const card = document.createElement('div');
    card.className = 'card';

    const head = document.createElement('div');
    head.className = 'head';
    const headTitle = document.createElement('span');
    headTitle.textContent = data.labels.headTitle;
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = data.badge || data.labels.defaultBadge;
    head.append(headTitle, badge);

    card.appendChild(head);

    if (data.title) {
      const titleEl = document.createElement('p');
      titleEl.className = 'title';
      titleEl.textContent = data.title;
      card.appendChild(titleEl);
    }

    const body = document.createElement('p');
    if (data.error) {
      body.className = 'error';
      body.textContent = data.error;
    } else {
      body.className = 'body';
      body.textContent = data.loading ? data.labels.loadingText : data.summary;
    }
    card.appendChild(body);

    if (data.hint) {
      const hint = document.createElement('p');
      hint.className = 'hint';
      hint.textContent = data.hint;
      card.appendChild(hint);
    }

    const actions = document.createElement('div');
    actions.className = 'actions';

    if (!data.loading && !data.error && data.summary) {
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.textContent = data.labels.copy;
      copyBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        let copied = false;
        try {
          if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            await navigator.clipboard.writeText(data.summary);
            copied = true;
          }
        } catch {}
        if (!copied) {
          try {
            const ta = document.createElement('textarea');
            ta.value = data.summary;
            ta.setAttribute('readonly', '');
            ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;user-select:text;';
            document.body.appendChild(ta);
            ta.select();
            copied = document.execCommand('copy');
            ta.remove();
          } catch {}
        }
        copyBtn.textContent = copied ? data.labels.copied : data.labels.copyFailed;
      });
      actions.appendChild(copyBtn);
    }

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = data.labels.close;
    const dismiss = () => {
      host.remove();
      window.removeEventListener('keydown', onKey, true);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') dismiss();
    };
    window.addEventListener('keydown', onKey, true);
    closeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      dismiss();
    });
    actions.appendChild(closeBtn);

    card.appendChild(actions);
    shadow.append(style, card);
    document.documentElement.appendChild(host);
  })()`

  try {
    await contents.executeJavaScriptInIsolatedWorld(SUMMARY_WORLD_ID, [{ code: script }])
  } catch {
    // ignore if page navigated away
  }
}

async function requestGeminiSummary(
  apiKey: string,
  input: { title: string; url: string; content: string; isSelection?: boolean }
): Promise<{ ok: true; text: string; model: string } | { ok: false; error: string }> {
  const models = [GEMINI_DEFAULT_MODEL, GEMINI_FALLBACK_MODEL]
  const sess = getSummarizeSession()
  let lastError = pickLang(
    'Gemini özet servisine bağlanılamadı.',
    'Could not connect to the Gemini summary service.'
  )

  for (const model of models) {
    const spec = buildGeminiSummarizeRequest(apiKey, model, input)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), SUMMARY_TIMEOUT_MS)
    try {
      const res = await sess.fetch(spec.url, {
        method: 'POST',
        credentials: 'omit',
        redirect: 'error',
        headers: spec.headers,
        body: spec.body,
        signal: controller.signal
      })
      if (!res.ok) {
        await res.body?.cancel().catch(() => {})
        lastError = formatGeminiHttpError(res.status)
        if (res.status === 401 || res.status === 403) break
        continue
      }
      const json: unknown = await res.json()
      const text = parseGeminiResponse(json)
      if (text) return { ok: true, text, model }
      lastError = pickLang('Gemini boş bir özet döndürdü.', 'Gemini returned an empty summary.')
    } catch {
      lastError = pickLang(
        'Gemini özet isteği zaman aşımına uğradı veya ağ hatası oluştu.',
        'Gemini summary request timed out or encountered a network error.'
      )
    } finally {
      clearTimeout(timer)
    }
  }

  return { ok: false, error: lastError }
}

export async function summarizeWebContents(
  contents: WebContents,
  selectionText?: string
): Promise<boolean> {
  if (!contents || contents.isDestroyed()) return false
  const url = contents.getURL()
  if (!/^https?:\/\//i.test(url)) return false

  const trimmedSelection = (selectionText ?? '').trim()
  const isSelection = trimmedSelection.length >= 60
  const pageTitle = contents.getTitle() || ''

  await showSummaryOverlay(contents, {
    title: pageTitle,
    summary: '',
    badge: isSelection ? pickLang('Seçim', 'Selection') : pickLang('Sayfa', 'Page'),
    loading: true
  })

  let content = trimmedSelection
  let title = pageTitle
  let headings: string[] = []

  if (!isSelection) {
    const extracted = await extractPageContent(contents)
    if (!extracted || extracted.content.length < 60) {
      await showSummaryOverlay(contents, {
        title: pageTitle,
        summary: '',
        badge: pickLang('Hata', 'Error'),
        error: pickLang(
          'Bu sayfadan özetlenecek yeterli metin çıkarılamadı.',
          'Could not extract enough text from this page to summarize.'
        )
      })
      return false
    }
    content = extracted.content
    title = extracted.title || pageTitle
    headings = extracted.headings
  }

  if (contents.isDestroyed()) return false

  const userSettings = getUserConfig().settings
  const useOpenAICompatible =
    userSettings?.ai_provider === 'openai-compatible' &&
    Boolean(sanitizeOpenAIBaseUrl(userSettings.ai_openai_base_url)) &&
    Boolean(sanitizeOpenAIModel(userSettings.ai_openai_model))

  if (useOpenAICompatible) {
    const prompt = [
      pickLang(
        isSelection
          ? 'Seçili metni Türkçe olarak net ve özlü şekilde özetle.'
          : 'Web sayfasını Türkçe olarak net ve özlü şekilde özetle.',
        isSelection
          ? 'Summarize the selected text clearly and concisely in English.'
          : 'Summarize the web page clearly and concisely in English.'
      ),
      pickLang(
        'Önce 1-2 cümlelik Ana Fikir, ardından 4-6 kısa madde (•) yaz.',
        'Start with a 1-2 sentence Main Idea, then 4-6 short bullet points (•).'
      ),
      title ? pickLang(`Başlık: ${title}`, `Title: ${title}`) : '',
      url ? pickLang(`Adres: ${url}`, `URL: ${url}`) : '',
      pickLang('İçerik:', 'Content:'),
      content.slice(0, MAX_SUMMARY_INPUT_CHARS)
    ]
      .filter(Boolean)
      .join('\n')

    const customRes = await requestOpenAICompatibleChat({
      messages: [{ role: 'user', content: prompt }],
      maxTokens: 700,
      temperature: 0.25
    })
    if (contents.isDestroyed()) return false
    if (customRes.ok) {
      await showSummaryOverlay(contents, {
        title,
        summary: customRes.answer,
        badge: `OpenAI · ${customRes.model}`
      })
      return true
    }

    const fallback = buildLocalExtractiveSummary({ title, content, headings })
    await showSummaryOverlay(contents, {
      title,
      summary: fallback,
      badge: pickLang('Yerel Yedek', 'Local Fallback'),
      hint: pickLang(
        `${customRes.error} Aşağıda yerel hızlı özet gösteriliyor.`,
        `${customRes.error} Showing a local quick summary below.`
      )
    })
    return false
  }

  const apiKey = await loadGeminiApiKey()

  if (!apiKey) {
    const localSummary = buildLocalExtractiveSummary({ title, content, headings })
    await showSummaryOverlay(contents, {
      title,
      summary: localSummary,
      badge: pickLang('Yerel Hızlı Özet', 'Local Quick Summary'),
      hint: pickLang(
        'AI özeti için Ayarlar → Genel → Yapay Zekâ bölümünden Gemini anahtarı veya kendi OpenAI uyumlu sunucunu (Ollama, LM Studio) ekleyebilirsin.',
        'For AI summaries, add a Gemini key or your own OpenAI-compatible server (Ollama, LM Studio) in Settings → General → AI.'
      )
    })
    return true
  }

  const aiResult = await requestGeminiSummary(apiKey, {
    title,
    url,
    content,
    isSelection
  })
  if (contents.isDestroyed()) return false

  if (aiResult.ok) {
    await showSummaryOverlay(contents, {
      title,
      summary: aiResult.text,
      badge: `Gemini · ${aiResult.model}`
    })
    return true
  }

  const fallback = buildLocalExtractiveSummary({ title, content, headings })
  await showSummaryOverlay(contents, {
    title,
    summary: fallback,
    badge: pickLang('Yerel Yedek', 'Local Fallback'),
    hint: pickLang(
      `${aiResult.error} Aşağıda yerel hızlı özet gösteriliyor.`,
      `${aiResult.error} Showing a local quick summary below.`
    )
  })
  return false
}
