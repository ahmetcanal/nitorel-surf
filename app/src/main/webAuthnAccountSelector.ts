import {
  BrowserWindow,
  dialog,
  webContents,
  type SelectWebauthnAccountDetails,
  type Session
} from 'electron'
import {
  buildWebAuthnAccountDialogPlan,
  resolveWebAuthnDialogResponse
} from './webAuthnAccountPolicy'

const attachedSessions = new WeakSet<Session>()

function resolveParentWindow(details: SelectWebauthnAccountDetails): BrowserWindow | undefined {
  try {
    const topFrame = details.frame?.top
    if (topFrame && !topFrame.isDestroyed()) {
      for (const wc of webContents.getAllWebContents()) {
        if (!wc.isDestroyed() && wc.mainFrame === topFrame) {
          const owner = BrowserWindow.fromWebContents(wc)
          if (owner && !owner.isDestroyed()) return owner
          break
        }
      }
    }
  } catch {
    // Frame may already have navigated or been destroyed.
  }
  const focused = BrowserWindow.getFocusedWindow()
  if (focused && !focused.isDestroyed()) return focused
  return undefined
}

/**
 * Registers Electron's `select-webauthn-account` handler on a browser session so roaming
 * FIDO2 authenticators with multiple discoverable passkeys present a native chooser instead
 * of failing immediately with `NotAllowedError`.
 */
export function attachWebAuthnAccountSelector(targetSession: Session): void {
  if (attachedSessions.has(targetSession)) return
  attachedSessions.add(targetSession)

  targetSession.on('select-webauthn-account', (_event, details, callback) => {
    let settled = false
    const finish = (credentialId: string | null) => {
      if (settled) return
      settled = true
      try {
        callback(credentialId)
      } catch {
        // Session or renderer request already ended.
      }
    }

    const plan = buildWebAuthnAccountDialogPlan(details)
    if (plan.kind === 'cancel') {
      finish(null)
      return
    }

    const options = {
      type: 'question' as const,
      title: plan.title,
      message: plan.message,
      detail: plan.detail,
      buttons: plan.buttons,
      cancelId: plan.cancelId,
      defaultId: plan.defaultId,
      noLink: true
    }

    const parent = resolveParentWindow(details)
    const promptPromise = parent
      ? dialog.showMessageBox(parent, options)
      : dialog.showMessageBox(options)

    void promptPromise
      .then((result) => {
        finish(resolveWebAuthnDialogResponse(plan, result.response))
      })
      .catch(() => {
        finish(null)
      })
  })
}
