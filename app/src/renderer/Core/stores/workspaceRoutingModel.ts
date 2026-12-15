export const ROUTING_STORAGE_KEY = 'nitorel-workspace-routing-v1'
export const MAX_ROUTING_RULES = 100
export type WorkspaceRoute = { host: string; workspaceId: string }
export type WorkspaceRoutingState = { enabled: boolean; rules: WorkspaceRoute[] }

// Accept only web URLs without embedded credentials. Match canonical hostnames,
// not arbitrary substrings, regex patterns, page content, or full browsing history.
export function routingHost(raw: unknown): string | null {
  if (
    typeof raw !== 'string' ||
    raw.length > 8192 ||
    [...raw].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127)
  )
    return null
  try {
    const u = new URL(raw)
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return null
    const h = u.hostname.toLowerCase().replace(/\.$/, '')
    if (
      !h ||
      h.length > 253 ||
      !h.split('.').every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
    )
      return null
    return h
  } catch {
    return null
  }
}

function canonicalRuleHost(raw: unknown): string | null {
  if (typeof raw !== 'string' || !/^[a-z0-9.-]+$/i.test(raw)) return null
  const host = routingHost(`https://${raw}`)
  return host === raw.toLowerCase().replace(/\.$/, '') ? host : null
}

export function normalizeRoutingState(raw: unknown): WorkspaceRoutingState {
  const state: WorkspaceRoutingState = { enabled: true, rules: [] }
  if (!raw || typeof raw !== 'object') return state
  const input = raw as Partial<WorkspaceRoutingState>
  state.enabled = input.enabled !== false
  if (!Array.isArray(input.rules)) return state
  const rules = new Map<string, WorkspaceRoute>()
  for (const rule of input.rules.slice(0, MAX_ROUTING_RULES)) {
    const host = canonicalRuleHost(rule?.host)
    if (
      !host ||
      typeof rule?.workspaceId !== 'string' ||
      !rule.workspaceId.trim() ||
      rule.workspaceId.length > 128
    )
      continue
    rules.set(host, { host, workspaceId: rule.workspaceId })
  }
  state.rules = [...rules.values()]
  return state
}

export function loadRoutingState(storage?: Pick<Storage, 'getItem'> | null): WorkspaceRoutingState {
  try {
    return normalizeRoutingState(JSON.parse(storage?.getItem(ROUTING_STORAGE_KEY) ?? 'null'))
  } catch {
    return normalizeRoutingState(null)
  }
}

export function putWorkspaceRoute(
  state: WorkspaceRoutingState,
  rawHost: string,
  workspaceId: string
): WorkspaceRoutingState {
  const host = canonicalRuleHost(rawHost)
  if (!host || typeof workspaceId !== 'string' || !workspaceId.trim() || workspaceId.length > 128)
    return state
  const previous = state.rules.find((r) => r.host === host)
  if (
    previous?.workspaceId === workspaceId ||
    (!previous && state.rules.length >= MAX_ROUTING_RULES)
  )
    return state
  return { ...state, rules: [...state.rules.filter((r) => r.host !== host), { host, workspaceId }] }
}

export function resolveWorkspaceRoute(
  state: WorkspaceRoutingState,
  url: unknown,
  validWorkspaceIds: Iterable<string>
): string | null {
  if (!state.enabled) return null
  const host = routingHost(url)
  if (!host) return null
  const valid = new Set(validWorkspaceIds)
  const match = state.rules
    .filter((r) => valid.has(r.workspaceId) && (host === r.host || host.endsWith('.' + r.host)))
    .sort((a, b) => b.host.length - a.host.length)[0]
  return match?.workspaceId ?? null
}
