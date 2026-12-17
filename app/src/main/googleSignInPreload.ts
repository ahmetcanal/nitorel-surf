import { join } from 'path'
import type { Session } from 'electron'
import { useLogScope } from '@deta/utils'

const log = useLogScope('GoogleSignInPreload')
const registered = new WeakSet<Session>()

/**
 * Runs preload/googleSignIn.js in every frame of the session, popups included, so that
 * accounts.google.com sees a page identity that matches the Firefox User-Agent the request
 * headers already carry. Safe to call more than once per session.
 */
export function registerGoogleSignInPreload(target: Session): void {
  if (registered.has(target)) return
  registered.add(target)
  try {
    target.registerPreloadScript({
      type: 'frame',
      id: 'nitorel-google-sign-in',
      filePath: join(__dirname, '../preload/googleSignIn.js')
    })
  } catch (error) {
    log.error('could not register the Google sign-in preload', error)
  }
}
