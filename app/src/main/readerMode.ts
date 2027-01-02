import type { WebContents } from 'electron'
import { pickLang } from '@deta/utils/i18n'
import defuddleSource from './vendor/defuddle.full.js?raw'
import { getUserConfig } from './config'
import { READER_ALLOWED_TAGS, READER_DROP_WITH_CONTENT_TAGS } from './readerSanitize'

// Distinct isolated world so Reader Mode never touches the page's main JS world.
const READER_WORLD_ID = 1100

export type ReaderToggleResult =
  | { ok: true; active: boolean }
  | { ok: false; reason: 'unsupported' | 'empty' | 'error' }

/**
 * Toggles a clean, distraction-free Reader Mode overlay on the active web page.
 * Runs Defuddle + strict DOMParser allowlist sanitization inside an isolated world.
 */
export async function toggleReaderModeOnWebContents(
  contents: WebContents
): Promise<ReaderToggleResult> {
  if (!contents || contents.isDestroyed()) {
    return { ok: false, reason: 'unsupported' }
  }

  const url = contents.getURL()
  if (!/^https?:\/\//i.test(url)) {
    return { ok: false, reason: 'unsupported' }
  }

  const userSettings = getUserConfig().settings
  const initialTheme = userSettings.app_style === 'dark' ? 'dark' : 'paper'
  const readerScale =
    typeof userSettings.reader_font_scale === 'number' &&
    Number.isFinite(userSettings.reader_font_scale)
      ? Math.max(0.8, Math.min(1.5, userSettings.reader_font_scale))
      : 1
  const initialFontSize = Math.round(19 * readerScale)
  const fontPreset = userSettings.app_font_preset ?? 'default'
  const initialFontFamily =
    fontPreset === 'sans'
      ? "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
      : fontPreset === 'mono'
        ? "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace"
        : "Georgia, 'Iowan Old Style', 'Times New Roman', serif"
  const customAccent =
    typeof userSettings.app_accent_color === 'string' &&
    /^#[0-9a-f]{6}$/i.test(userSettings.app_accent_color.trim())
      ? userSettings.app_accent_color.trim()
      : ''

  const allowedJson = JSON.stringify(READER_ALLOWED_TAGS)
  const dropJson = JSON.stringify(READER_DROP_WITH_CONTENT_TAGS)
  const readerLabelsJson = JSON.stringify({
    headerPrefix: pickLang('Okuyucu Modu · ', 'Reader Mode · '),
    readMinSuffix: pickLang(' dk okuma', ' min read'),
    originalPage: pickLang('Orijinal Sayfa (Alt+R)', 'Original Page (Alt+R)'),
    themePaper: pickLang('Kağıt', 'Paper'),
    themeLight: pickLang('Açık', 'Light'),
    themeDark: pickLang('Koyu', 'Dark')
  })

  const script = `(() => {
    const HOST_ID = 'nitorel-surf-reader-host';
    const existing = document.getElementById(HOST_ID);
    if (existing) {
      existing.remove();
      document.documentElement.style.overflow = existing.dataset.prevOverflow || '';
      return { ok: true, active: false };
    }

    if (typeof globalThis.Defuddle !== 'function') {
      ${defuddleSource}
    }

    const DefuddleCtor = globalThis.Defuddle;
    if (typeof DefuddleCtor !== 'function') {
      return { ok: false, reason: 'error' };
    }

    const parsed = new DefuddleCtor(document, { url: location.href }).parse();
    const rawHtml = (parsed && typeof parsed.content === 'string') ? parsed.content.trim() : '';
    if (!rawHtml || rawHtml.length < 40) {
      return { ok: false, reason: 'empty' };
    }

    const ALLOWED = new Set(${allowedJson});
    const DROP = new Set(${dropJson});

    const isSafeUrl = (raw, allowDataImage) => {
      if (typeof raw !== 'string') return false;
      const t = raw.trim();
      if (!t) return false;
      if (t.startsWith('#') || t.startsWith('/')) return true;
      if (allowDataImage && /^data:image\\/(png|jpeg|jpg|webp|gif);base64,/i.test(t)) return true;
      try {
        const u = new URL(t, location.href);
        return u.protocol === 'https:' || u.protocol === 'http:';
      } catch {
        return false;
      }
    };

    const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
    const cleanNode = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        return document.createTextNode(node.textContent || '');
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return null;
      const tag = node.tagName.toLowerCase();
      if (DROP.has(tag)) return null;
      if (!ALLOWED.has(tag)) {
        const frag = document.createDocumentFragment();
        for (const child of Array.from(node.childNodes)) {
          const cleaned = cleanNode(child);
          if (cleaned) frag.appendChild(cleaned);
        }
        return frag;
      }
      const el = document.createElement(tag);
      if (tag === 'a') {
        const href = node.getAttribute('href');
        if (isSafeUrl(href, false)) {
          el.setAttribute('href', new URL(href, location.href).toString());
          el.setAttribute('target', '_blank');
          el.setAttribute('rel', 'noopener noreferrer');
        }
      } else if (tag === 'img') {
        const src = node.getAttribute('src');
        if (!isSafeUrl(src, true)) return null;
        el.setAttribute('src', src.startsWith('data:') ? src : new URL(src, location.href).toString());
        const alt = node.getAttribute('alt');
        if (alt) el.setAttribute('alt', alt);
        el.setAttribute('loading', 'lazy');
      }
      for (const child of Array.from(node.childNodes)) {
        const cleaned = cleanNode(child);
        if (cleaned) el.appendChild(cleaned);
      }
      return el;
    };

    const bodyFrag = document.createDocumentFragment();
    for (const child of Array.from(doc.body.childNodes)) {
      const cleaned = cleanNode(child);
      if (cleaned) bodyFrag.appendChild(cleaned);
    }

    const plainText = (doc.body.textContent || '').trim();
    const words = plainText ? plainText.split(/\\s+/).length : 0;
    const readMin = Math.max(1, Math.round(words / 200));

    const host = document.createElement('div');
    host.id = HOST_ID;
    host.dataset.prevOverflow = document.documentElement.style.overflow || '';
    host.style.cssText = 'display:block;position:fixed;inset:0;z-index:2147483647;margin:0;padding:0;pointer-events:auto;';
    const shadow = host.attachShadow({ mode: 'closed' });

    let theme = ${JSON.stringify(initialTheme)};
    let fontSize = ${initialFontSize};

    const style = document.createElement('style');
    style.textContent = \`
      :host { all: initial; display: block; position: fixed; inset: 0; z-index: 2147483647; pointer-events: auto; }
      .shell {
        position: fixed;
        inset: 0;
        overflow-y: auto;
        pointer-events: auto;
        font-family: ${initialFontFamily};
        transition: background 140ms ease, color 140ms ease;
      }
      .shell[data-theme="paper"] { --bg: #fbf6ec; background: #fbf6ec; color: #1b1712; --muted: #6c6358; --line: rgba(27,23,18,0.16); --card: #f2e8d5; --accent: ${customAccent || '#b86f28'}; }
      .shell[data-theme="light"] { --bg: #ffffff; background: #ffffff; color: #18181b; --muted: #6b7280; --line: rgba(0,0,0,0.12); --card: #f4f4f5; --accent: ${customAccent || '#2563eb'}; }
      .shell[data-theme="dark"] { --bg: #181614; background: #181614; color: #ece6dc; --muted: #a1978b; --line: rgba(255,255,255,0.16); --card: #24211e; --accent: ${customAccent || '#e5a45c'}; }
      .toolbar {
        position: sticky;
        top: 0;
        z-index: 10;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 10px 20px;
        background: var(--bg);
        border-bottom: 1px solid var(--line);
        font-family: Inter, system-ui, sans-serif;
        font-size: 13px;
      }
      .controls { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      button {
        padding: 5px 10px;
        border-radius: 8px;
        border: 1px solid var(--line);
        background: var(--card);
        color: inherit;
        font: inherit;
        font-weight: 600;
        cursor: pointer;
        user-select: none;
      }
      button:hover { filter: brightness(0.94); }
      button.active {
        border-color: var(--accent);
        box-shadow: inset 0 0 0 1px var(--accent);
      }
      .size-label {
        font-size: 12px;
        color: var(--muted);
        min-width: 34px;
        text-align: center;
        font-variant-numeric: tabular-nums;
      }
      .article {
        max-width: 700px;
        margin: 0 auto;
        padding: 36px 24px 80px;
        line-height: 1.75;
      }
      h1.title {
        margin: 0 0 12px;
        font-size: 2em;
        line-height: 1.22;
        font-weight: 700;
      }
      .meta {
        margin: 0 0 28px;
        padding-bottom: 16px;
        border-bottom: 1px solid var(--line);
        color: var(--muted);
        font-family: Inter, system-ui, sans-serif;
        font-size: 13.5px;
      }
      .body p { margin: 0 0 1.15em; }
      .body h2, .body h3, .body h4 { line-height: 1.3; margin: 1.5em 0 0.6em; }
      .body a { color: var(--accent); text-decoration: underline; }
      .body img { max-width: 100%; height: auto; border-radius: 10px; margin: 16px 0; display: block; }
      .body blockquote { margin: 1.2em 0; padding: 8px 16px; border-left: 3px solid var(--accent); background: var(--card); border-radius: 0 8px 8px 0; }
      .body pre { overflow-x: auto; padding: 14px; border-radius: 10px; background: var(--card); font-family: ui-monospace, monospace; font-size: 0.85em; }
      .body code { font-family: ui-monospace, monospace; font-size: 0.9em; }
      .body table { width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 0.9em; }
      .body th, .body td { border: 1px solid var(--line); padding: 8px 10px; text-align: left; }
    \`;

    const shell = document.createElement('div');
    shell.className = 'shell';
    shell.dataset.theme = theme;

    const toolbar = document.createElement('div');
    toolbar.className = 'toolbar';

    const labels = ${readerLabelsJson};
    const left = document.createElement('div');
    left.textContent = labels.headerPrefix + readMin + labels.readMinSuffix;

    const controls = document.createElement('div');
    controls.className = 'controls';

    const sizeLabel = document.createElement('span');
    sizeLabel.className = 'size-label';
    sizeLabel.textContent = fontSize + 'px';

    const smaller = document.createElement('button');
    smaller.type = 'button';
    smaller.textContent = 'A−';
    smaller.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      fontSize = Math.max(14, fontSize - 2);
      article.style.fontSize = fontSize + 'px';
      sizeLabel.textContent = fontSize + 'px';
    });

    const larger = document.createElement('button');
    larger.type = 'button';
    larger.textContent = 'A+';
    larger.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      fontSize = Math.min(28, fontSize + 2);
      article.style.fontSize = fontSize + 'px';
      sizeLabel.textContent = fontSize + 'px';
    });

    const themeButtons = [];
    const syncThemeButtons = () => {
      for (const item of themeButtons) {
        const active = item.id === theme;
        item.btn.classList.toggle('active', active);
        item.btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      }
    };

    const mkTheme = (id, label) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        theme = id;
        shell.dataset.theme = theme;
        syncThemeButtons();
      });
      themeButtons.push({ id, btn: b });
      return b;
    };

    const closeReader = () => {
      host.remove();
      document.documentElement.style.overflow = host.dataset.prevOverflow || '';
      window.removeEventListener('keydown', onKeyDown, true);
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeReader();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = labels.originalPage;
    closeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeReader();
    });

    controls.append(
      smaller,
      sizeLabel,
      larger,
      mkTheme('paper', labels.themePaper),
      mkTheme('light', labels.themeLight),
      mkTheme('dark', labels.themeDark),
      closeBtn
    );
    syncThemeButtons();
    toolbar.append(left, controls);

    const article = document.createElement('article');
    article.className = 'article';
    article.style.fontSize = fontSize + 'px';

    const titleEl = document.createElement('h1');
    titleEl.className = 'title';
    titleEl.textContent = (parsed.title || document.title || location.hostname).trim();

    const metaParts = [parsed.site || location.hostname];
    if (parsed.author) metaParts.push(parsed.author);
    if (parsed.published) metaParts.push(parsed.published);
    const metaEl = document.createElement('p');
    metaEl.className = 'meta';
    metaEl.textContent = metaParts.filter(Boolean).join(' · ');

    const bodyEl = document.createElement('div');
    bodyEl.className = 'body';
    bodyEl.appendChild(bodyFrag);

    article.append(titleEl, metaEl, bodyEl);
    shell.append(toolbar, article);
    shadow.append(style, shell);

    document.documentElement.style.overflow = 'hidden';
    document.documentElement.appendChild(host);
    return { ok: true, active: true };
  })()`

  try {
    const res = (await contents.executeJavaScriptInIsolatedWorld(READER_WORLD_ID, [
      { code: script }
    ])) as ReaderToggleResult
    return res ?? { ok: false, reason: 'error' }
  } catch {
    return { ok: false, reason: 'error' }
  }
}
