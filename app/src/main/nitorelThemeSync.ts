import type { Session, WebContents } from 'electron'
import {
  buildNitorelAppearanceCookieValue,
  buildNitorelThemeSyncScript,
  isNitorelThemeHost
} from './nitorelThemeSyncPolicy'

const NITOREL_APPEARANCE_COOKIE = 'nitorel_appearance'

export async function syncNitorelAppsThemeCookie(
  targetSession: Session,
  scheme: 'light' | 'dark'
): Promise<void> {
  try {
    const existing = await targetSession.cookies.get({
      url: 'https://nitorel.com',
      name: NITOREL_APPEARANCE_COOKIE
    })
    const value = buildNitorelAppearanceCookieValue(scheme, existing[0]?.value ?? null)
    const expirationDate = Math.floor(Date.now() / 1000) + 31536000
    await targetSession.cookies.set({
      url: 'https://nitorel.com',
      name: NITOREL_APPEARANCE_COOKIE,
      value,
      domain: '.nitorel.com',
      path: '/',
      secure: true,
      httpOnly: false,
      sameSite: 'lax',
      expirationDate
    })
  } catch {
    // Best-effort sync; never block startup or theme switching
  }
}

export function syncNitorelAppsThemeOnWebContents(
  contents: WebContents,
  scheme: 'light' | 'dark'
): void {
  if (!contents || contents.isDestroyed()) return
  const url = contents.getURL()
  if (!isNitorelThemeHost(url)) return
  void contents.executeJavaScript(buildNitorelThemeSyncScript(scheme)).catch(() => {})
}
