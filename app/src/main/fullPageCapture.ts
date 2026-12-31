import type { WebContents } from 'electron'
import { pickLang } from '../shared/lang.mjs'

/*
 * Full-page screenshots for a tab's WebContents.
 *
 * `Page.captureScreenshot` with `captureBeyondViewport` alone is not enough in
 * Electron: content outside the viewport often comes back blank or the call
 * falls back to the visible area. Instead the page's viewport is temporarily
 * resized (Emulation.setDeviceMetricsOverride) to the full document height so
 * every part is laid out and painted, captured, then restored.
 *
 * Many sites (docs, mail, chat, dashboards) scroll inside an element while the
 * document itself is exactly one screen tall. Those are expanded for the
 * duration of the capture by unlocking the fixed-height ancestors of the
 * largest scrolling element, so the capture shows its whole content.
 */

export const MAX_FULL_PAGE_HEIGHT = 16384
export const MAX_FULL_PAGE_WIDTH = 4096
const SETTLE_MS = 250
const RESTORE_KEY = '__nitorelFullPageRestore'

type PageSize = { width: number; height: number; viewportWidth: number; viewportHeight: number }

/** Runs in the page: expands an inner scroller if the document itself does not scroll. */
const EXPAND_SCRIPT = `(() => {
  const KEY = ${JSON.stringify(RESTORE_KEY)};
  const doc = document.scrollingElement || document.documentElement;
  const vw = window.innerWidth, vh = window.innerHeight;
  const restore = [];
  const setStyle = (el, prop, value) => {
    restore.push([el, prop, el.style.getPropertyValue(prop), el.style.getPropertyPriority(prop)]);
    el.style.setProperty(prop, value, 'important');
  };
  if (doc.scrollHeight <= vh + 2) {
    let best = null, bestArea = 0;
    for (const el of document.querySelectorAll('body *')) {
      if (el.scrollHeight <= el.clientHeight + 40) continue;
      const oy = getComputedStyle(el).overflowY;
      if (oy !== 'auto' && oy !== 'scroll' && oy !== 'overlay') continue;
      const r = el.getBoundingClientRect();
      const area = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
      if (area > bestArea) { best = el; bestArea = area; }
    }
    if (best && bestArea >= vw * vh * 0.25) {
      for (let el = best; el && el !== document.documentElement; el = el.parentElement) {
        setStyle(el, 'height', 'auto');
        setStyle(el, 'max-height', 'none');
        setStyle(el, 'overflow', 'visible');
      }
      setStyle(document.documentElement, 'height', 'auto');
      setStyle(document.documentElement, 'overflow', 'visible');
    }
  }
  window[KEY] = restore;
  return {
    width: Math.max(doc.scrollWidth, vw),
    height: Math.max(doc.scrollHeight, document.body ? document.body.scrollHeight : 0, vh),
    viewportWidth: vw,
    viewportHeight: vh
  };
})()`

const RESTORE_SCRIPT = `(() => {
  const list = window[${JSON.stringify(RESTORE_KEY)}] || [];
  for (let i = list.length - 1; i >= 0; i--) {
    const [el, prop, value, priority] = list[i];
    if (value) el.style.setProperty(prop, value, priority); else el.style.removeProperty(prop);
  }
  delete window[${JSON.stringify(RESTORE_KEY)}];
})()`

/** Undoes the inner-scroller expansion; safe to call when nothing was expanded. */
export async function restorePageAfterCapture(contents: WebContents): Promise<void> {
  if (contents.isDestroyed()) return
  await contents.executeJavaScript(RESTORE_SCRIPT, true).catch(() => {})
}

export function clampCaptureSize(size: PageSize): { width: number; height: number } {
  const width = Math.max(320, Math.min(MAX_FULL_PAGE_WIDTH, Math.ceil(size.viewportWidth || 1280)))
  const height = Math.max(
    Math.ceil(size.viewportHeight || 200),
    Math.min(MAX_FULL_PAGE_HEIGHT, Math.ceil(size.height || 0))
  )
  return { width, height }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export async function captureFullPagePng(contents: WebContents): Promise<Buffer> {
  const dbg = contents.debugger
  const attachedHere = !dbg.isAttached()
  if (attachedHere) dbg.attach('1.3')
  let overridden = false
  try {
    const evaluated = (await dbg.sendCommand('Runtime.evaluate', {
      expression: EXPAND_SCRIPT,
      returnByValue: true
    })) as { result?: { value?: PageSize } }
    const size = evaluated.result?.value
    if (!size) throw new Error(pickLang('sayfa boyutu okunamadı', 'could not read page size'))
    const { width, height } = clampCaptureSize(size)

    await dbg.sendCommand('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 0,
      mobile: false
    })
    overridden = true
    // Let lazy images and layout settle at the new viewport size.
    await wait(SETTLE_MS)

    const shot = (await dbg.sendCommand('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      captureBeyondViewport: false,
      clip: { x: 0, y: 0, width, height, scale: 1 }
    })) as { data?: string }
    if (!shot?.data) throw new Error(pickLang('boş ekran görüntüsü', 'empty screenshot'))
    return Buffer.from(shot.data, 'base64')
  } finally {
    if (!contents.isDestroyed() && dbg.isAttached()) {
      if (overridden) await dbg.sendCommand('Emulation.clearDeviceMetricsOverride').catch(() => {})
      await dbg.sendCommand('Runtime.evaluate', { expression: RESTORE_SCRIPT }).catch(() => {})
      if (attachedHere) {
        try {
          dbg.detach()
        } catch {
          // already detached
        }
      }
    }
  }
}
