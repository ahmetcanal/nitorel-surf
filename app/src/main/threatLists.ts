/** Parsing and lookup for the phishing and malware host lists (see phishingProtection.ts). */

export type ThreatKind = 'phishing' | 'malware'

/** One host per line; comments start with "#" or "!". Anything not a host name is skipped. */
export function parseDomainList(text: string): string[] {
  const hosts: string[] = []
  for (const raw of text.split('\n')) {
    const line = raw.trim().toLowerCase()
    if (!line || line.startsWith('#') || line.startsWith('!')) continue
    const host = line.split(/\s+/).pop() ?? ''
    if (/^[a-z0-9.-]+\.[a-z0-9-]{2,}$/.test(host) && !host.startsWith('.')) hosts.push(host)
  }
  return hosts
}

/** The threat a host (or one of its parent domains) is listed for, if any. */
export function lookupHost(
  hostname: string,
  table: ReadonlyMap<string, ThreatKind>
): ThreatKind | null {
  const parts = hostname.toLowerCase().replace(/\.$/, '').split('.')
  for (let i = 0; i < parts.length - 1; i++) {
    const kind = table.get(parts.slice(i).join('.'))
    if (kind) return kind
  }
  return null
}
