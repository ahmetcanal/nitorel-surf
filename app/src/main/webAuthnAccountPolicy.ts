import { pickLang } from '../shared/lang.mjs'

export interface WebAuthnAccountLike {
  credentialId?: string | null
  displayName?: string | null
  name?: string | null
  userHandle?: string | null
}

export interface SelectWebauthnAccountDetailsLike {
  relyingPartyId?: string | null
  accounts?: ReadonlyArray<WebAuthnAccountLike> | null
}

export interface WebAuthnAccountDialogPrompt {
  kind: 'prompt'
  title: string
  message: string
  detail: string
  buttons: string[]
  cancelId: number
  defaultId: number
  credentialIds: string[]
  truncatedCount: number
}

export type WebAuthnAccountDialogPlan = { kind: 'cancel' } | WebAuthnAccountDialogPrompt

export const MAX_WEBAUTHN_ACCOUNTS = 8

function stripControlChars(input: string): string {
  let out = ''
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i)
    out += code <= 0x1f || code === 0x7f ? ' ' : input[i]
  }
  return out
}

export function sanitizeWebAuthnText(value: unknown, maxLength = 80): string {
  if (typeof value !== 'string') return ''
  const cleaned = stripControlChars(value).replace(/\s+/g, ' ').trim()
  if (!cleaned) return ''
  if (cleaned.length <= maxLength) return cleaned
  return `${cleaned.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`
}

export function formatWebAuthnAccountLabel(account: WebAuthnAccountLike, index: number): string {
  const displayName = sanitizeWebAuthnText(account.displayName, 48)
  const name = sanitizeWebAuthnText(account.name, 48)
  if (displayName && name && displayName.toLowerCase() !== name.toLowerCase()) {
    return `${displayName} (${name})`
  }
  if (displayName) return displayName
  if (name) return name
  return pickLang(`Geçiş anahtarı #${index + 1}`, `Passkey #${index + 1}`)
}

export function buildWebAuthnAccountDialogPlan(
  details: SelectWebauthnAccountDetailsLike | null | undefined
): WebAuthnAccountDialogPlan {
  const rawAccounts = Array.isArray(details?.accounts) ? details.accounts : []
  const seen = new Set<string>()
  const uniqueAccounts: Array<{ credentialId: string; account: WebAuthnAccountLike }> = []

  for (const account of rawAccounts) {
    const credentialId =
      typeof account?.credentialId === 'string' ? account.credentialId.trim() : ''
    if (!credentialId || seen.has(credentialId)) continue
    seen.add(credentialId)
    uniqueAccounts.push({ credentialId, account })
  }

  if (uniqueAccounts.length === 0) {
    return { kind: 'cancel' }
  }

  const visible = uniqueAccounts.slice(0, MAX_WEBAUTHN_ACCOUNTS)
  const truncatedCount = Math.max(0, uniqueAccounts.length - visible.length)
  const rpId = sanitizeWebAuthnText(details?.relyingPartyId, 96) || pickLang('Bu site', 'This site')
  const labels = visible.map((entry, idx) => formatWebAuthnAccountLabel(entry.account, idx))

  const detailLines = [
    pickLang(
      `${rpId} için güvenlik anahtarınızda birden fazla kayıtlı geçiş anahtarı (passkey) bulundu.`,
      `Multiple saved passkeys were found on your security key for ${rpId}.`
    ),
    pickLang(
      'Devam etmek istediğiniz hesabı seçin veya isteği iptal etmek için Vazgeç düğmesine basın.',
      'Select the account you want to continue with, or press Cancel to abort the request.'
    )
  ]
  if (truncatedCount > 0) {
    detailLines.push(
      pickLang(
        `Not: İlk ${visible.length} hesap gösteriliyor (${truncatedCount} ek kayıt gizlendi).`,
        `Note: Showing the first ${visible.length} accounts (${truncatedCount} additional entries hidden).`
      )
    )
  }

  return {
    kind: 'prompt',
    title: pickLang('Geçiş anahtarı seç', 'Choose a passkey'),
    message: pickLang(`${rpId} için giriş hesabını seçin`, `Choose a sign-in account for ${rpId}`),
    detail: detailLines.join('\n'),
    buttons: [pickLang('Vazgeç', 'Cancel'), ...labels],
    cancelId: 0,
    defaultId: 1,
    credentialIds: visible.map((entry) => entry.credentialId),
    truncatedCount
  }
}

export function resolveWebAuthnDialogResponse(
  plan: WebAuthnAccountDialogPlan,
  responseIndex: number
): string | null {
  if (plan.kind !== 'prompt') return null
  if (!Number.isInteger(responseIndex) || responseIndex <= 0) return null
  const idx = responseIndex - 1
  if (idx < 0 || idx >= plan.credentialIds.length) return null
  return plan.credentialIds[idx] ?? null
}
