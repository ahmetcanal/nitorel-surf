/**
 * Pure policy for synchronizing Nitorel Surf's light/dark theme (`app_style`) with
 * first-party Nitorel web apps (`dump.nitorel.com`, `marks.nitorel.com`, `day.nitorel.com`,
 * `nitorel.com`) via the shared `.nitorel.com` `nitorel_appearance` cookie and live DOM update.
 *
 * No Electron imports so this module can be unit-tested directly with `node --test`.
 */

const VALID_FONT_SIZES = new Set(['s', 'm', 'l'])

export function isNitorelThemeHost(rawUrl: unknown): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl) return false
  try {
    const u = new URL(rawUrl)
    if (u.protocol !== 'https:' || u.username || u.password) return false
    const host = u.hostname.toLowerCase()
    return host === 'nitorel.com' || host.endsWith('.nitorel.com')
  } catch {
    return false
  }
}

export function buildNitorelAppearanceCookieValue(
  scheme: 'light' | 'dark',
  existingCookie?: string | null
): string {
  const theme = scheme === 'dark' ? 'gece' : 'kagit'
  let warmth = '0'
  let fontSize = 'm'
  let dots = '1'

  if (typeof existingCookie === 'string' && existingCookie.trim()) {
    const parts = decodeURIComponent(existingCookie.trim()).split('.')
    const w = Number(parts[1])
    if (Number.isFinite(w)) warmth = String(Math.min(60, Math.max(0, Math.round(w))))
    if (parts[2] && VALID_FONT_SIZES.has(parts[2])) fontSize = parts[2]
    if (parts[3] === '0' || parts[3] === '1') dots = parts[3]
  }

  return `${theme}.${warmth}.${fontSize}.${dots}`
}

export function buildNitorelThemeSyncScript(scheme: 'light' | 'dark'): string {
  const palette = scheme === 'dark' ? 'gece' : 'kagit'
  const mode = scheme === 'dark' ? 'dark' : 'light'
  return `(() => {
    try {
      const host = (location.hostname || '').toLowerCase();
      if (location.protocol !== 'https:' || (host !== 'nitorel.com' && !host.endsWith('.nitorel.com'))) return;
      const palette = ${JSON.stringify(palette)};
      const mode = ${JSON.stringify(mode)};
      let prev = {};
      try {
        const raw = localStorage.getItem('nitorel-appearance');
        if (raw) prev = JSON.parse(raw) || {};
      } catch {}
      const next = {
        theme: palette,
        warmth: typeof prev.warmth === 'number' ? prev.warmth : 0,
        fontSize: prev.fontSize === 's' || prev.fontSize === 'l' ? prev.fontSize : 'm',
        dots: prev.dots !== false
      };
      try {
        localStorage.setItem('nitorel-appearance', JSON.stringify(next));
        localStorage.removeItem('nitorel-desk-theme');
      } catch {}
      const root = document.documentElement;
      if (root) {
        root.dataset.nitorelTheme = palette;
        root.dataset.deskTheme = mode;
        root.dataset.theme = mode;
        root.style.colorScheme = mode;
      }
      window.dispatchEvent(new CustomEvent('nitorel-appearance', { detail: next }));
    } catch {}
  })()`
}
