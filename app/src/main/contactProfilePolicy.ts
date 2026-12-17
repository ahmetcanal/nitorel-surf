/**
 * Simple local contact profile for opt-in quick form autofill.
 * Credit cards / payment credentials are explicitly out of scope to keep
 * the attack surface narrow. Never included in R2 layout sync or cloud logs.
 */
export interface ContactProfile {
  fullName: string
  email: string
  phone: string
  address: string
  city: string
  postalCode: string
  country: string
}

export function emptyContactProfile(): ContactProfile {
  return {
    fullName: '',
    email: '',
    phone: '',
    address: '',
    city: '',
    postalCode: '',
    country: ''
  }
}

function cleanField(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return ''
  let out = ''
  for (let i = 0; i < raw.length && out.length < maxLen; i++) {
    const code = raw.charCodeAt(i)
    if (code >= 32 && code !== 127) out += raw[i]
  }
  return out.trim()
}

export function sanitizeContactProfile(raw: unknown): ContactProfile {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return emptyContactProfile()
  }
  const rec = raw as Record<string, unknown>
  return {
    fullName: cleanField(rec.fullName, 120),
    email: cleanField(rec.email, 160),
    phone: cleanField(rec.phone, 40),
    address: cleanField(rec.address, 240),
    city: cleanField(rec.city, 80),
    postalCode: cleanField(rec.postalCode, 24),
    country: cleanField(rec.country, 80)
  }
}

export function hasContactProfileData(profile: ContactProfile): boolean {
  return Boolean(
    profile.fullName ||
      profile.email ||
      profile.phone ||
      profile.address ||
      profile.city ||
      profile.postalCode ||
      profile.country
  )
}
