type FrameIdentity = { processId: number; routingId: number; url: string }

export function isTopFrame(
  sender: FrameIdentity | null | undefined,
  main: FrameIdentity | null | undefined
): boolean {
  return (
    !!sender && !!main && sender.processId === main.processId && sender.routingId === main.routingId
  )
}

/** Privileged resource views must be managed and match the exact internal document route. */
export function isResourceDocument(url: string): boolean {
  try {
    const parsed = new URL(url)
    return (
      parsed.protocol === 'surf:' &&
      parsed.hostname === 'surf' &&
      !parsed.username &&
      !parsed.password &&
      !parsed.port &&
      (!parsed.searchParams.has('raw') || parsed.searchParams.get('raw') === 'false') &&
      (/^\/(resource|notebook)\/[^/]+\/?$/.test(parsed.pathname) ||
        parsed.pathname === '/notebook' ||
        parsed.pathname === '/notebook/') &&
      !/%2f|%5c/i.test(parsed.pathname)
    )
  } catch {
    return false
  }
}

function normalizeFileUrlForComparison(url: URL): string {
  if (url.protocol === 'file:' && /^\/[a-z]:\//i.test(url.pathname)) {
    url.pathname = `/${url.pathname[1].toUpperCase()}${url.pathname.slice(2)}`
  }
  return url.href
}

export function isExpectedDocument(url: string, expected: string): boolean {
  try {
    const actual = new URL(url)
    const target = new URL(expected)
    actual.search = actual.hash = ''
    target.search = target.hash = ''
    return (
      !actual.username &&
      !actual.password &&
      normalizeFileUrlForComparison(actual) === normalizeFileUrlForComparison(target)
    )
  } catch {
    return false
  }
}

export function isCoreDocument(url: string): boolean {
  try {
    const parsed = new URL(url)
    return (
      parsed.protocol === 'surf-internal:' &&
      parsed.hostname.toLowerCase() === 'core' &&
      parsed.pathname === '/Core/core.html' &&
      !parsed.username &&
      !parsed.password &&
      !parsed.port
    )
  } catch {
    return false
  }
}

export function isOverlayDocument(url: string): boolean {
  try {
    const parsed = new URL(url)
    return (
      parsed.protocol === 'surf-internal:' &&
      parsed.hostname.toLowerCase() === 'core' &&
      parsed.pathname === '/Overlay/overlay.html' &&
      !parsed.username &&
      !parsed.password &&
      !parsed.port
    )
  } catch {
    return false
  }
}
