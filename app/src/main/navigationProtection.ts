import { app, type WebContents } from 'electron'
import { pickLang } from '@deta/utils/i18n'
import { getUserConfig } from './config'
import { httpsUpgradeFallback, httpsUpgradeFor, httpsUpgradeSucceeded } from './httpsUpgrade'
import { interceptFlaggedNavigation } from './phishingProtection'
import { stripTrackingParams } from './trackingParams'

type Details = {
  url: string
  method: string
  resourceType?: string
  webContents?: WebContents
}
type Decision = { cancel?: boolean; redirectURL?: string }

/** Phishing check for a request; runs before every other navigation rule. */
export function phishingDecision(details: Details): Decision | null {
  return interceptFlaggedNavigation(details) ? { cancel: true } : null
}

/**
 * HTTPS-first upgrade and tracking-parameter removal for a top-level navigation. One change
 * per pass: the redirected request comes through here again for the next one.
 */
export function cleanNavigationDecision(details: Details): Decision | null {
  if (details.resourceType !== 'mainFrame') return null
  const settings = getUserConfig().settings
  if (settings?.https_upgrade !== false) {
    const upgraded = httpsUpgradeFor(details.url, details.method)
    if (upgraded) return { redirectURL: upgraded }
  }
  if (settings?.strip_tracking_params !== false && details.method.toUpperCase() === 'GET') {
    const clean = stripTrackingParams(details.url)
    if (clean) return { redirectURL: clean }
  }
  return null
}

/** The Wayback Machine's latest copy of a page. */
export function waybackUrl(url: string): string {
  return `https://web.archive.org/web/${url}`
}

const WAYBACK_WORLD_ID = 1120

/** A card in the page's corner, in its own isolated world, offering the archived copy. */
function showWaybackCard(contents: WebContents, url: string, status: number): void {
  const data = JSON.stringify({
    archive: waybackUrl(url),
    ariaLabel: pickLang('Arşiv kopyası', 'Archived copy'),
    heading: pickLang(`Bu sayfa bulunamadı (${status})`, `Page not found (${status})`),
    body: pickLang(
      "Wayback Machine'de arşivlenmiş bir kopyası olabilir.",
      'An archived copy may be available on the Wayback Machine.'
    ),
    closeLabel: pickLang('Kapat', 'Close'),
    openLabel: pickLang('Arşivi aç', 'Open archive')
  })
  const code = `(() => {
    const ID = 'nitorel-surf-wayback-card';
    document.getElementById(ID)?.remove();
    const data = ${data};
    const host = document.createElement('div');
    host.id = ID;
    host.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483647;max-width:360px;';
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = \`<style>
      .card{font:14px/1.45 Inter,system-ui,sans-serif;background:#fbf6ec;color:#1b1712;border:1.5px solid #1b1712;
        border-radius:14px;box-shadow:4px 4px 0 #1b1712;padding:14px 16px;display:grid;gap:10px}
      @media (prefers-color-scheme: dark){.card{background:#211e1b;color:#f4eee3;border-color:rgba(244,238,227,.3);box-shadow:none}}
      strong{font-size:14.5px} .row{display:flex;gap:8px;justify-content:flex-end}
      button{font:600 13px Inter,system-ui,sans-serif;border-radius:9px;padding:7px 12px;cursor:pointer;border:1.5px solid currentColor;background:transparent;color:inherit}
      .go{background:#1b1712;color:#fbf6ec;border-color:#1b1712}
    </style>
    <div class="card" role="dialog">
      <strong class="heading"></strong>
      <span class="body"></span>
      <div class="row"><button class="close" type="button"></button><button class="go" type="button"></button></div>
    </div>\`;
    root.querySelector('.card').setAttribute('aria-label', data.ariaLabel);
    root.querySelector('.heading').textContent = data.heading;
    root.querySelector('.body').textContent = data.body;
    root.querySelector('.close').textContent = data.closeLabel;
    root.querySelector('.go').textContent = data.openLabel;
    root.querySelector('.close').addEventListener('click', () => host.remove());
    root.querySelector('.go').addEventListener('click', () => { location.href = data.archive; });
    (document.body || document.documentElement).appendChild(host);
  })()`
  contents.executeJavaScriptInIsolatedWorld(WAYBACK_WORLD_ID, [{ code }]).catch(() => undefined)
}

function isWebUrl(url: string): boolean {
  return /^https?:\/\//i.test(url)
}

function watch(contents: WebContents): void {
  let missing: { url: string; status: number } | null = null

  contents.on('did-navigate', (_event, url, httpResponseCode) => {
    if (!isWebUrl(url)) return
    httpsUpgradeSucceeded(url)
    const archived = /^https?:\/\/web\.archive\.org\//i.test(url)
    missing =
      (httpResponseCode === 404 || httpResponseCode === 410) && !archived
        ? { url, status: httpResponseCode }
        : null
  })

  // The card goes in once the error page's document is ready.
  contents.on('dom-ready', () => {
    if (!missing || contents.getURL() !== missing.url) return
    showWaybackCard(contents, missing.url, missing.status)
    missing = null
  })

  contents.on('did-fail-load', (_event, errorCode, _description, validatedURL, isMainFrame) => {
    if (!isMainFrame) return
    const fallback = httpsUpgradeFallback(validatedURL, errorCode)
    if (fallback) setImmediate(() => !contents.isDestroyed() && void contents.loadURL(fallback))
  })
}

let installed = false

/** Watches every web page: Wayback suggestion on 404/410 and the HTTPS-first fallback. */
export function installNavigationWatchers(): void {
  if (installed) return
  installed = true
  app.on('web-contents-created', (_event, contents) => {
    const type = contents.getType()
    if (type === 'browserView' || type === 'webview' || type === 'window') watch(contents)
  })
}
