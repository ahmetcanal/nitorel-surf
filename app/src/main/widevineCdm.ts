export interface EcsComponentsStatusEntry {
  status?: string
  version?: string
  path?: string
  error?: { code?: string; message?: string }
}

export interface EcsComponentsApi {
  whenReady: (opts?: { minimumVersion?: string }) => Promise<void>
  start?: (opts?: { minimumVersion?: string }) => void
  status?: () => Record<string, EcsComponentsStatusEntry>
}

export interface WidevineCdmInitResult {
  status: 'ready' | 'unsupported-runtime' | 'error' | 'timeout'
  componentsStatus?: Record<string, EcsComponentsStatusEntry>
  error?: string
}

/**
 * Prepares the official castLabs Electron for Content Security (ECS) Widevine CDM
 * via `components.whenReady()`.
 *
 * Security & startup guarantees:
 * - Never copies, bundles, or sideloads unofficial CDM binaries.
 * - Never relaxes Chromium sandbox or DRM/VMP verification.
 * - On stock Electron (where `components` is absent), returns `'unsupported-runtime'` immediately.
 * - On network, timeout, or CDM errors, returns a structured result and NEVER throws or blocks
 *   normal browser startup.
 */
export async function prepareWidevineCdm(
  components?: EcsComponentsApi | null,
  opts: { timeoutMs?: number; logger?: Pick<Console, 'info' | 'warn'> } = {}
): Promise<WidevineCdmInitResult> {
  if (!components || typeof components.whenReady !== 'function') {
    return { status: 'unsupported-runtime' }
  }

  const timeoutMs = opts.timeoutMs ?? 15_000
  let timer: ReturnType<typeof setTimeout> | undefined

  try {
    const outcome = await Promise.race<'ready' | 'timeout'>([
      components.whenReady().then(() => 'ready' as const),
      new Promise<'timeout'>((resolve) => {
        timer = setTimeout(() => resolve('timeout'), timeoutMs)
        if (typeof timer === 'object' && timer && 'unref' in timer) {
          timer.unref()
        }
      })
    ])

    const snapshot = typeof components.status === 'function' ? components.status() : undefined

    if (outcome === 'timeout') {
      opts.logger?.warn?.(
        '[widevine] ECS components.whenReady() timed out; continuing normal startup'
      )
      return { status: 'timeout', componentsStatus: snapshot }
    }

    opts.logger?.info?.('[widevine] ECS components ready')
    return { status: 'ready', componentsStatus: snapshot }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    opts.logger?.warn?.(
      '[widevine] ECS components.whenReady() failed; continuing normal startup:',
      message
    )
    const snapshot =
      typeof components.status === 'function'
        ? (() => {
            try {
              return components.status()
            } catch {
              return undefined
            }
          })()
        : undefined
    return { status: 'error', error: message, componentsStatus: snapshot }
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}
