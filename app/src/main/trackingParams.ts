/**
 * Query parameters that only identify a click, a campaign or a mail for analytics. Removing
 * them never changes the page a site serves, so links are cleaned before they load and the
 * address that ends up in history, Marks and collections is the plain one.
 * Kept in sync with android/app/src/main/java/com/nitorel/surf/TrackingParams.kt.
 */
export const TRACKING_PARAMS: ReadonlySet<string> = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
  'utm_name',
  'utm_reader',
  'utm_brand',
  'utm_social',
  'utm_social-type',
  'fbclid',
  'gclid',
  'gclsrc',
  'dclid',
  'gbraid',
  'wbraid',
  'msclkid',
  'yclid',
  'twclid',
  'ttclid',
  'igshid',
  'mc_cid',
  'mc_eid',
  '_hsenc',
  '_hsmi',
  'mkt_tok',
  'vero_id',
  'vero_conv',
  'oly_anon_id',
  'oly_enc_id',
  '__s',
  'rb_clickid',
  's_cid',
  'ml_subscriber',
  'ml_subscriber_hash',
  'srsltid'
])

/** The URL without tracking parameters, or null when there was nothing to remove. */
export function stripTrackingParams(url: string): string | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
  if (!parsed.search) return null
  const keys = [...parsed.searchParams.keys()]
  const drop = keys.filter((key) => TRACKING_PARAMS.has(key.toLowerCase()))
  if (drop.length === 0) return null
  for (const key of drop) parsed.searchParams.delete(key)
  // An empty query leaves a bare "?" behind; drop it.
  if (![...parsed.searchParams.keys()].length) parsed.search = ''
  return parsed.href
}
