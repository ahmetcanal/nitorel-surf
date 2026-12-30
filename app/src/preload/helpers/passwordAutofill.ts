import { ipcRenderer } from 'electron'
import {
  classifyContactField,
  pickLoginFieldIndices,
  resolveContactFieldValue,
  type AutofillInputDescriptor,
  type ContactProfileFields
} from './autofillDomPolicy'

export const AUTOFILL_FILL_CREDENTIALS_CHANNEL = 'nitorel-autofill:fill-credentials'
export const AUTOFILL_FILL_GENERATED_CHANNEL = 'nitorel-autofill:fill-generated-password'
export const AUTOFILL_FILL_CONTACT_CHANNEL = 'nitorel-autofill:fill-contact-profile'
export const AUTOFILL_CREDENTIAL_SUBMITTED_CHANNEL = 'nitorel-autofill:credential-submitted'

function isElementVisible(el: HTMLElement): boolean {
  if (!el.isConnected) return false
  const style = window.getComputedStyle(el)
  if (style.display === 'none' || style.visibility === 'hidden') return false
  const rect = el.getBoundingClientRect()
  return rect.width > 0 && rect.height > 0
}

function describeInput(el: HTMLInputElement | HTMLTextAreaElement): AutofillInputDescriptor {
  return {
    type: el instanceof HTMLInputElement ? el.type || 'text' : 'textarea',
    name: el.name || '',
    id: el.id || '',
    autocomplete: el.getAttribute('autocomplete') || '',
    placeholder: el.placeholder || '',
    ariaLabel: el.getAttribute('aria-label') || '',
    value: el.value || '',
    disabled: el.disabled,
    readOnly: el.readOnly,
    visible: isElementVisible(el)
  }
}

/**
 * Sets an input value in a way that works with React, Vue, Svelte, and vanilla forms.
 */
function setNativeInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value')
  if (descriptor && typeof descriptor.set === 'function') {
    descriptor.set.call(el, value)
  } else {
    el.value = value
  }
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

function collectInputs(root: ParentNode): HTMLInputElement[] {
  return Array.from(root.querySelectorAll('input')) as HTMLInputElement[]
}

function isExactHttpsOrigin(expectedOrigin: unknown): boolean {
  if (!process.isMainFrame || window.top !== window) return false
  if (window.location.protocol !== 'https:') return false
  if (typeof expectedOrigin !== 'string' || !expectedOrigin) return false
  return window.location.origin.toLowerCase() === expectedOrigin.toLowerCase()
}

export function initPasswordAutofillPreload(): void {
  if (!process.isMainFrame || window.top !== window) return

  let lastSubmittedSignature = ''
  let lastSubmittedAt = 0

  const reportCredentialsFromRoot = (root: ParentNode) => {
    if (window.location.protocol !== 'https:') return
    // Fast path: avoid querying all inputs or calling getComputedStyle/getBoundingClientRect
    // (which forces synchronous layout reflow on every web button click) unless a password
    // input in this scope actually holds a value.
    const passwordFields = root.querySelectorAll('input[type="password"]')
    let hasFilledPassword = false
    for (let i = 0; i < passwordFields.length; i++) {
      if ((passwordFields[i] as HTMLInputElement).value.length > 0) {
        hasFilledPassword = true
        break
      }
    }
    if (!hasFilledPassword) return
    const inputs = collectInputs(root)
    if (inputs.length === 0) return
    const descriptors = inputs.map(describeInput)
    const { usernameIndex, passwordIndex } = pickLoginFieldIndices(descriptors, true)
    if (passwordIndex === -1) return

    const password = inputs[passwordIndex].value
    if (!password) return
    const username = usernameIndex !== -1 ? inputs[usernameIndex].value.trim() : ''

    const sig = `${window.location.origin}\0${username}\0${password}`
    const now = Date.now()
    if (sig === lastSubmittedSignature && now - lastSubmittedAt < 3000) return
    lastSubmittedSignature = sig
    lastSubmittedAt = now

    ipcRenderer.send(AUTOFILL_CREDENTIAL_SUBMITTED_CHANNEL, {
      username,
      password
    })
  }

  // Native form submit
  window.addEventListener(
    'submit',
    (event: Event) => {
      const target = event.target
      if (target instanceof HTMLFormElement) {
        reportCredentialsFromRoot(target)
      }
    },
    true
  )

  // SPA logins that handle Enter inside password input without native form submission
  window.addEventListener(
    'keydown',
    (event: KeyboardEvent) => {
      if (event.key !== 'Enter') return
      const active = document.activeElement
      if (active instanceof HTMLInputElement && active.type.toLowerCase() === 'password') {
        const scope: ParentNode = active.form ?? document
        reportCredentialsFromRoot(scope)
      }
    },
    true
  )

  // SPA logins triggered by clicking a submit-like button near a filled password input
  window.addEventListener(
    'click',
    (event: MouseEvent) => {
      const target = event.target as Element | null
      const btn = target?.closest?.('button, input[type="submit"], [role="button"]')
      if (!btn) return
      const form = btn.closest('form')
      if (form) {
        reportCredentialsFromRoot(form)
        return
      }
      const pw = document.querySelector('input[type="password"]') as HTMLInputElement | null
      if (pw && pw.value.length > 0) {
        reportCredentialsFromRoot(document)
      }
    },
    true
  )

  // Main -> Preload: Fill saved username + password strictly on exact HTTPS origin
  ipcRenderer.on(
    AUTOFILL_FILL_CREDENTIALS_CHANNEL,
    (
      _event,
      payload: { expectedOrigin?: string; username?: string; password?: string } | undefined
    ) => {
      if (!payload || !isExactHttpsOrigin(payload.expectedOrigin)) return
      if (typeof payload.password !== 'string' || !payload.password) return

      const active = document.activeElement
      const scope: ParentNode =
        active instanceof HTMLInputElement && active.form ? active.form : document
      const inputs = collectInputs(scope)
      const descriptors = inputs.map(describeInput)
      const { usernameIndex, passwordIndex } = pickLoginFieldIndices(descriptors, false)

      if (usernameIndex !== -1 && typeof payload.username === 'string' && payload.username) {
        setNativeInputValue(inputs[usernameIndex], payload.username)
      }
      if (passwordIndex !== -1) {
        setNativeInputValue(inputs[passwordIndex], payload.password)
        inputs[passwordIndex].focus()
      } else if (active instanceof HTMLInputElement && active.type.toLowerCase() === 'password') {
        setNativeInputValue(active, payload.password)
      }
    }
  )

  // Main -> Preload: Fill a newly generated strong password into visible password field(s)
  ipcRenderer.on(
    AUTOFILL_FILL_GENERATED_CHANNEL,
    (_event, payload: { expectedOrigin?: string; password?: string } | undefined) => {
      if (!payload || !isExactHttpsOrigin(payload.expectedOrigin)) return
      if (typeof payload.password !== 'string' || !payload.password) return

      const active = document.activeElement
      const scope: ParentNode =
        active instanceof HTMLInputElement && active.form ? active.form : document
      const passwordInputs = collectInputs(scope).filter(
        (el) =>
          el.type.toLowerCase() === 'password' &&
          !el.disabled &&
          !el.readOnly &&
          isElementVisible(el)
      )
      if (passwordInputs.length === 0) return

      // Fill up to 2 password fields (e.g. password + confirm password on sign-up forms)
      for (const el of passwordInputs.slice(0, 2)) {
        setNativeInputValue(el, payload.password)
      }
      passwordInputs[0].focus()
    }
  )

  // Main -> Preload: Explicit user-triggered local contact profile fill (HTTPS only)
  ipcRenderer.on(
    AUTOFILL_FILL_CONTACT_CHANNEL,
    (_event, payload: { expectedOrigin?: string; profile?: ContactProfileFields } | undefined) => {
      if (!payload?.profile || !isExactHttpsOrigin(payload.expectedOrigin)) return

      const active = document.activeElement
      const scope: ParentNode =
        (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) && active.form
          ? active.form
          : document
      const fields = Array.from(scope.querySelectorAll('input, textarea')) as Array<
        HTMLInputElement | HTMLTextAreaElement
      >

      for (const field of fields) {
        const kind = classifyContactField(describeInput(field))
        if (!kind) continue
        const value = resolveContactFieldValue(kind, payload.profile)
        if (!value) continue
        setNativeInputValue(field, value)
      }
    }
  )
}
