/*
 * Registered as a session-wide frame preload, so it also runs in OAuth popup windows that get
 * no page preload. On accounts.google.com the main process sends a Firefox User-Agent and
 * strips Sec-CH-UA headers, but page scripts could still see Chromium through
 * navigator.userAgentData and navigator.vendor. Google's sign-in checks treat that mismatch
 * as an embedded or automated browser ("This browser or app may not be secure"), so make the
 * page-visible values match the Firefox identity. Every other site is left untouched.
 */
import { contextBridge } from 'electron'

if (location.protocol === 'https:' && location.hostname === 'accounts.google.com') {
  try {
    contextBridge.executeInMainWorld({
      func: () => {
        const proto = Navigator.prototype as unknown as Record<string, unknown>
        delete proto.userAgentData
        Object.defineProperty(Navigator.prototype, 'vendor', {
          configurable: true,
          enumerable: true,
          get: () => ''
        })
      }
    })
  } catch {
    // Older runtimes without executeInMainWorld: sign-in keeps the header-only behaviour.
  }
}
