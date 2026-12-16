import { useLogScope } from '@deta/utils'
import { NITOREL_PROFILE, getNitorelAccount } from './nitorelBridge'

const log = useLogScope('Nitorel Apps')

/*
 * Dump, Marks and Day open in Surf's side panel, like the weekly agenda. The panel opens
 * at the app sidebar maximum width (600px, clamped to viewport - 500px on narrow windows).
 * The panel uses the same `persist:horizon` session as the web tabs, so the nitorel.com
 * sign-in is shared. Signed out: the panel opens the Nitorel sign-in page instead.
 */

export type NitorelApp = 'dump' | 'marks' | 'day'

const APPS: Record<NitorelApp, string> = {
  dump: 'https://dump.nitorel.com',
  marks: 'https://marks.nitorel.com/app',
  day: 'https://day.nitorel.com/today'
}

export const isNitorelApp = (value: unknown): value is NitorelApp =>
  typeof value === 'string' && Object.hasOwn(APPS, value)

export async function openNitorelApp(app: NitorelApp, openInSidebar: (url: string) => void) {
  let signedIn: { id: string; email: string } | null = null
  try {
    signedIn = await getNitorelAccount()
  } catch (error) {
    // Session check failed (offline / 5xx). Log and still open the target app URL
    // so the sidebar surfaces the real network/server error instead of doing nothing.
    log.error(`Nitorel session check failed before opening ${app}`, error)
    openInSidebar(APPS[app])
    return
  }
  openInSidebar(signedIn ? APPS[app] : NITOREL_PROFILE)
}
