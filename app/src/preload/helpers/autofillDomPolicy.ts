export interface AutofillInputDescriptor {
  type: string
  name: string
  id: string
  autocomplete: string
  placeholder: string
  ariaLabel: string
  value: string
  disabled: boolean
  readOnly: boolean
  visible: boolean
}

export interface ContactProfileFields {
  fullName: string
  email: string
  phone: string
  address: string
  city: string
  postalCode: string
  country: string
}

export type ContactFieldKind =
  | 'fullName'
  | 'givenName'
  | 'familyName'
  | 'email'
  | 'phone'
  | 'address'
  | 'city'
  | 'postalCode'
  | 'country'

const USERNAME_HINTS =
  /\b(user(name)?|login|email|e-?mail|mail|account|identifier|handle|kullanici|eposta)\b/i
const SKIP_USERNAME_TYPES = new Set([
  'hidden',
  'password',
  'checkbox',
  'radio',
  'submit',
  'button',
  'reset',
  'file',
  'image',
  'range',
  'color',
  'date',
  'time',
  'number'
])

function isEditableTextLike(field: AutofillInputDescriptor): boolean {
  if (field.disabled || field.readOnly || !field.visible) return false
  const type = (field.type || 'text').toLowerCase()
  return !SKIP_USERNAME_TYPES.has(type)
}

function fieldSignal(field: AutofillInputDescriptor): string {
  return `${field.autocomplete} ${field.name} ${field.id} ${field.placeholder} ${field.ariaLabel}`
}

/**
 * Given ordered input descriptors from a form/document, finds the best
 * (usernameIndex, passwordIndex) pair for filling or capturing login credentials.
 */
export function pickLoginFieldIndices(
  fields: readonly AutofillInputDescriptor[],
  preferFilledPassword = false
): { usernameIndex: number; passwordIndex: number } {
  let passwordIndex = -1
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i]
    if (f.disabled || f.readOnly || !f.visible) continue
    if (f.type.toLowerCase() !== 'password') continue
    if (preferFilledPassword) {
      if (f.value.length > 0) {
        passwordIndex = i
        break
      }
    } else {
      passwordIndex = i
      break
    }
  }
  if (passwordIndex === -1) {
    return { usernameIndex: -1, passwordIndex: -1 }
  }

  let bestUsernameIndex = -1
  let bestScore = -1

  // Prefer an editable text/email input appearing before the password field
  for (let i = passwordIndex - 1; i >= 0; i--) {
    const f = fields[i]
    if (!isEditableTextLike(f)) continue
    const ac = f.autocomplete.toLowerCase()
    const type = f.type.toLowerCase()
    let score = 1
    if (ac.includes('username') || ac.includes('email')) score += 10
    if (type === 'email') score += 6
    if (USERNAME_HINTS.test(fieldSignal(f))) score += 4
    // Closer input before password gets slight bonus
    if (passwordIndex - i <= 2) score += 2
    if (score > bestScore) {
      bestScore = score
      bestUsernameIndex = i
    }
  }

  return { usernameIndex: bestUsernameIndex, passwordIndex }
}

/**
 * Classifies a non-password input into a simple contact profile field.
 * Strictly ignores credit-card / payment autocomplete tokens and password fields.
 */
export function classifyContactField(field: AutofillInputDescriptor): ContactFieldKind | null {
  if (!isEditableTextLike(field)) return null
  const ac = field.autocomplete.toLowerCase()
  const sig = fieldSignal(field).toLowerCase()

  // Never touch payment / card / OTP / search / password fields
  if (
    /\bcc-/.test(ac) ||
    /\b(card|cvv|cvc|iban|expir|otp|one-time-code|search|query|password|passwd|sifre)\b/.test(sig)
  ) {
    return null
  }

  if (field.type.toLowerCase() === 'email' || /\bemail\b/.test(ac)) return 'email'
  if (field.type.toLowerCase() === 'tel' || /\btel\b/.test(ac)) return 'phone'
  if (/\bgiven-name\b/.test(ac)) return 'givenName'
  if (/\bfamily-name\b/.test(ac)) return 'familyName'
  if (/\bname\b/.test(ac) && !/\busername\b/.test(ac)) return 'fullName'
  if (/\b(street-address|address-line1)\b/.test(ac)) return 'address'
  if (/\baddress-level2\b/.test(ac)) return 'city'
  if (/\bpostal-code\b/.test(ac)) return 'postalCode'
  if (/\b(country|country-name)\b/.test(ac)) return 'country'

  if (/\b(e-?mail|eposta)\b/.test(sig)) return 'email'
  if (/\b(phone|telefon|mobile|gsm)\b/.test(sig)) return 'phone'
  if (/\b(first[_ -]?name|given[_ -]?name|adiniz)\b/.test(sig)) return 'givenName'
  if (/\b(last[_ -]?name|family[_ -]?name|surname|soyad)\b/.test(sig)) return 'familyName'
  if (/\b(full[_ -]?name|ad[_ -]?soyad|your[_ -]?name)\b/.test(sig)) return 'fullName'
  if (/\b(street|address|adres)\b/.test(sig)) return 'address'
  if (/\b(city|sehir|ilce)\b/.test(sig)) return 'city'
  if (/\b(zip|postal|postcode|posta[_ -]?kodu)\b/.test(sig)) return 'postalCode'
  if (/\b(country|ulke)\b/.test(sig)) return 'country'

  return null
}

export function resolveContactFieldValue(
  kind: ContactFieldKind,
  profile: ContactProfileFields
): string {
  const parts = profile.fullName.trim().split(/\s+/).filter(Boolean)
  switch (kind) {
    case 'fullName':
      return profile.fullName
    case 'givenName':
      return parts[0] ?? ''
    case 'familyName':
      return parts.length > 1 ? parts.slice(1).join(' ') : ''
    case 'email':
      return profile.email
    case 'phone':
      return profile.phone
    case 'address':
      return profile.address
    case 'city':
      return profile.city
    case 'postalCode':
      return profile.postalCode
    case 'country':
      return profile.country
  }
}
