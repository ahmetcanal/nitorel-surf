import type { WebContents } from 'electron'
import { parseGtxTranslation } from './translateParser'

const TRANSLATE_WORLD_ID = 1102
const MAX_TRANSLATE_CHARS = 3500
const TRANSLATE_TIMEOUT_MS = 6000

async function showTranslationOverlay(
  contents: WebContents,
  payload: { source: string; translated: string; sourceLang: string; error?: string }
): Promise<void> {
  if (!contents || contents.isDestroyed()) return
  const dataJson = JSON.stringify(payload)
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
    const langLabel = data.sourceLang ? data.sourceLang.toUpperCase() + ' → TR' : 'Çeviri → TR';
    head.textContent = 'Nitorel Çeviri · ' + langLabel;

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
      copyBtn.textContent = 'Kopyala';
      copyBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        try {
          await navigator.clipboard.writeText(data.translated);
          copyBtn.textContent = 'Kopyalandı';
        } catch {}
      });
      actions.appendChild(copyBtn);
    }

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = 'Kapat (Esc)';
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

export async function translateSelectionOnWebContents(
  contents: WebContents,
  rawText: string,
  targetLang = 'tr'
): Promise<boolean> {
  const source = rawText.trim().slice(0, MAX_TRANSLATE_CHARS)
  if (!source || !contents || contents.isDestroyed()) return false

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TRANSLATE_TIMEOUT_MS)
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(source)}`
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal
    })
    if (!res.ok) {
      await showTranslationOverlay(contents, {
        source,
        translated: '',
        sourceLang: '',
        error: 'Çeviri servisine şu an ulaşılamadı.'
      })
      return false
    }
    const json = await res.json()
    const parsed = parseGtxTranslation(json)
    if (!parsed) {
      await showTranslationOverlay(contents, {
        source,
        translated: '',
        sourceLang: '',
        error: 'Çeviri sonucu okunamadı.'
      })
      return false
    }
    await showTranslationOverlay(contents, {
      source,
      translated: parsed.translatedText,
      sourceLang: parsed.detectedSourceLang
    })
    return true
  } catch {
    await showTranslationOverlay(contents, {
      source,
      translated: '',
      sourceLang: '',
      error: 'Çeviri yapılamadı (bağlantı veya zaman aşımı).'
    })
    return false
  } finally {
    clearTimeout(timer)
  }
}
