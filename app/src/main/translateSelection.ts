import { session, type WebContents } from 'electron'
import { pickLang } from '@deta/utils/i18n'
import {
  buildTranslateRequests,
  formatTranslationHttpError,
  parseTranslationForEndpoint,
  type ParsedTranslation
} from './translateParser'
import { normalizeElectronUserAgent } from './userAgent'

const TRANSLATE_WORLD_ID = 1102
const MAX_TRANSLATE_CHARS = 3500
const TRANSLATE_TIMEOUT_MS = 6000

let translateSession: Electron.Session | null = null

/**
 * Isolated in-memory session using Chromium's network stack and normalized
 * Chrome User-Agent (bare Node/undici fetch receives HTTP 429 from Google
 * Translate), with no user cookies, cache, or disk persistence.
 */
function getTranslateSession(): Electron.Session {
  if (!translateSession) {
    translateSession = session.fromPartition('nitorel-translate', { cache: false })
    translateSession.setUserAgent(
      normalizeElectronUserAgent(translateSession.getUserAgent(), false)
    )
    translateSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))
  }
  return translateSession
}

async function showTranslationOverlay(
  contents: WebContents,
  payload: {
    source: string
    translated: string
    sourceLang: string
    targetLang: string
    error?: string
  }
): Promise<void> {
  if (!contents || contents.isDestroyed()) return
  const dataJson = JSON.stringify({
    ...payload,
    labels: {
      fallbackPrefix: pickLang('Çeviri → ', 'Translate → '),
      titlePrefix: pickLang('Nitorel Çeviri · ', 'Nitorel Translate · '),
      copy: pickLang('Kopyala', 'Copy'),
      copied: pickLang('Kopyalandı', 'Copied'),
      copyFailed: pickLang('Kopyalanamadı', 'Copy failed'),
      close: pickLang('Kapat (Esc)', 'Close (Esc)')
    }
  })
  const script = `(() => {
    const ID = 'nitorel-surf-translate-card';
    const prev = document.getElementById(ID);
    if (prev) prev.remove();

    const data = ${dataJson};
    const host = document.createElement('div');
    host.id = ID;
    host.style.cssText = 'display:block;position:fixed;right:18px;bottom:18px;z-index:2147483647;max-width:420px;width:calc(100vw - 36px);pointer-events:auto;';
    const shadow = host.attachShadow({ mode: 'closed' });

    const style = document.createElement('style');
    style.textContent = \`
      :host { all: initial; display: block; position: fixed; right: 18px; bottom: 18px; z-index: 2147483647; max-width: 420px; width: calc(100vw - 36px); pointer-events: auto; }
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
      }
      .head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 12px;
        font-weight: 700;
        opacity: 0.8;
      }
      .translated {
        margin: 0;
        font-size: 14px;
        line-height: 1.55;
        white-space: pre-wrap;
        max-height: 240px;
        overflow-y: auto;
      }
      .error {
        margin: 0;
        font-size: 13px;
        color: #dc2626;
      }
      .actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 8px;
      }
      button {
        padding: 5px 10px;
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
    const targetLabel = (data.targetLang || 'tr').toUpperCase();
    const langLabel = data.sourceLang
      ? data.sourceLang.toUpperCase() + ' → ' + targetLabel
      : data.labels.fallbackPrefix + targetLabel;
    head.textContent = data.labels.titlePrefix + langLabel;

    const body = document.createElement('p');
    if (data.error) {
      body.className = 'error';
      body.textContent = data.error;
    } else {
      body.className = 'translated';
      body.textContent = data.translated;
    }

    const actions = document.createElement('div');
    actions.className = 'actions';

    if (!data.error && data.translated) {
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.textContent = data.labels.copy;
      copyBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        let copied = false;
        try {
          if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            await navigator.clipboard.writeText(data.translated);
            copied = true;
          }
        } catch {}
        if (!copied) {
          try {
            const ta = document.createElement('textarea');
            ta.value = data.translated;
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

    card.append(head, body, actions);
    shadow.append(style, card);
    document.documentElement.appendChild(host);
  })()`

  try {
    await contents.executeJavaScriptInIsolatedWorld(TRANSLATE_WORLD_ID, [{ code: script }])
  } catch {
    // ignore if page navigated away
  }
}

type TranslationAttemptResult =
  | { ok: true; parsed: ParsedTranslation }
  | { ok: false; kind: 'http'; status: number }
  | { ok: false; kind: 'parse' }
  | { ok: false; kind: 'network' }

async function requestTranslation(
  source: string,
  targetLang: string
): Promise<TranslationAttemptResult> {
  const requests = buildTranslateRequests(source, targetLang)
  const translateSess = getTranslateSession()
  let lastFailure: Exclude<TranslationAttemptResult, { ok: true }> = { ok: false, kind: 'network' }

  for (const req of requests) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TRANSLATE_TIMEOUT_MS)
    try {
      const res = await translateSess.fetch(req.url, {
        method: req.method,
        credentials: 'omit',
        redirect: 'follow',
        headers: req.headers,
        body: req.body,
        signal: controller.signal
      })
      if (!res.ok) {
        await res.body?.cancel().catch(() => {})
        lastFailure = { ok: false, kind: 'http', status: res.status }
        continue
      }
      const json: unknown = await res.json()
      const parsed = parseTranslationForEndpoint(req.id, json)
      if (!parsed) {
        lastFailure = { ok: false, kind: 'parse' }
        continue
      }
      return { ok: true, parsed }
    } catch {
      lastFailure = { ok: false, kind: 'network' }
    } finally {
      clearTimeout(timer)
    }
  }

  return lastFailure
}

export async function translateSelectionOnWebContents(
  contents: WebContents,
  rawText: string,
  targetLang = 'tr'
): Promise<boolean> {
  const source = rawText.trim().slice(0, MAX_TRANSLATE_CHARS)
  if (!source || !contents || contents.isDestroyed()) return false

  const result = await requestTranslation(source, targetLang)
  if (contents.isDestroyed()) return false

  if (result.ok) {
    await showTranslationOverlay(contents, {
      source,
      translated: result.parsed.translatedText,
      sourceLang: result.parsed.detectedSourceLang,
      targetLang
    })
    return true
  }

  const error =
    result.kind === 'http'
      ? formatTranslationHttpError(result.status)
      : result.kind === 'parse'
        ? pickLang('Çeviri sonucu okunamadı.', 'Could not read translation result.')
        : pickLang(
            'Çeviri yapılamadı (bağlantı veya zaman aşımı).',
            'Translation failed (connection or timeout).'
          )

  await showTranslationOverlay(contents, {
    source,
    translated: '',
    sourceLang: '',
    targetLang,
    error
  })
  return false
}
