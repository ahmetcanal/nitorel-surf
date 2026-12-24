export const MAX_EXTERNAL_URL_LENGTH = 2048

function getOrigin(url: string): string | null {
  try {
    const origin = new URL(url).origin
    return origin === 'null' ? null : origin
  } catch {
    return null
  }
}

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

/**
 * Explicit allowlist of external desktop-app URL schemes that websites may ask to launch
 * after user consent (never web/internal/local/executable schemes).
 */
export const ALLOWED_EXTERNAL_PROTOCOLS = new Set<string>([
  'claude:',
  'zoomus:',
  'slack:',
  'spotify:',
  'steam:',
  'discord:',
  'skype:',
  'msteams:',
  'whatsapp:',
  'tg:',
  'notion:',
  'vscode:',
  'vscode-insiders:',
  'cursor:',
  'windsurf:',
  'zed:',
  'obsidian:',
  'linear:',
  'figma:',
  'raycast:',
  'warp:',
  'mailto:',
  'tel:',
  'maps:',
  'comgooglemaps:',
  'linkedin:'
])

export type ExternalProtocolValidation =
  | { valid: true; protocol: string; href: string }
  | { valid: false }

export function validateExternalProtocolUrl(url: string | undefined): ExternalProtocolValidation {
  if (typeof url !== 'string') return { valid: false }
  const trimmed = url.trim()
  if (!trimmed || trimmed.length > MAX_EXTERNAL_URL_LENGTH || hasControlChar(trimmed)) {
    return { valid: false }
  }
  try {
    const parsed = new URL(trimmed)
    const protocol = parsed.protocol.toLowerCase()
    if (!ALLOWED_EXTERNAL_PROTOCOLS.has(protocol)) return { valid: false }
    return { valid: true, protocol, href: parsed.href }
  } catch {
    return { valid: false }
  }
}

/**
 * Resolves the requesting HTTP(S)/web origin for an external protocol launch.
 * Hidden iframes or blank OAuth bootstrap frames may pass an empty or opaque `requestingUrl`;
 * in that case fall back to the host WebContents' HTTP(S) origin so the user still sees a prompt.
 */
export function resolveExternalRequestOrigin(
  requestingUrl: string | undefined,
  fallbackUrl: string | undefined
): string | null {
  const direct = typeof requestingUrl === 'string' ? getOrigin(requestingUrl) : null
  if (direct !== null) return direct
  if (typeof fallbackUrl !== 'string' || !fallbackUrl) return null
  try {
    const parsed = new URL(fallbackUrl)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    return parsed.origin === 'null' ? null : parsed.origin
  } catch {
    return null
  }
}

export function formatExternalProtocolLabel(protocol: string): string {
  const clean = protocol.replace(/:+$/, '')
  if (clean === 'claude') return 'Claude'
  if (clean === 'zoomus') return 'Zoom'
  if (clean === 'msteams') return 'Microsoft Teams'
  if (clean === 'tg') return 'Telegram'
  if (clean === 'mailto') return 'E-posta'
  if (clean === 'tel') return 'Telefon'
  if (clean === 'vscode') return 'VS Code'
  if (clean === 'vscode-insiders') return 'VS Code Insiders'
  if (clean === 'comgooglemaps') return 'Google Haritalar'
  return clean.charAt(0).toUpperCase() + clean.slice(1)
}
