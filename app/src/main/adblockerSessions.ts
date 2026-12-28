import type { ElectronBlocker } from '@ghostery/adblocker-electron'
import type { IpcMainInvokeEvent } from 'electron'

type CosmeticMessage = Parameters<ElectronBlocker['onInjectCosmeticFilters']>[2]

export const ADBLOCKER_INJECT_COSMETIC_CHANNEL = '@ghostery/adblocker/inject-cosmetic-filters'
export const ADBLOCKER_MUTATION_OBSERVER_CHANNEL =
  '@ghostery/adblocker/is-mutation-observer-enabled'

export interface AdblockerSessionLike {
  getPreloads(): string[]
  setPreloads(preloads: string[]): void
}

export interface AdblockerIpcMainLike {
  handle(
    channel: string,
    listener: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown
  ): void
  removeHandler(channel: string): void
}

export interface AdblockerSessionHooks {
  removeBeforeRequest: () => void
  removeHeadersReceived: () => void
}

export interface AdblockerCosmeticBridge {
  loadCosmeticFilters: boolean
  preloadPath: string | null
  onInjectCosmeticFilters: (
    event: IpcMainInvokeEvent,
    url: string,
    msg?: CosmeticMessage
  ) => Promise<void> | void
  onIsMutationObserverEnabled: (event: IpcMainInvokeEvent) => Promise<boolean> | boolean
}

type PartitionEntry = {
  session: AdblockerSessionLike
  hooks: AdblockerSessionHooks
  cosmeticEnabled: boolean
  preloadPath: string | null
}

/**
 * Multi-session lifecycle controller for `@ghostery/adblocker-electron`.
 *
 * `@ghostery/adblocker-electron`'s built-in `BlockingContext.enable()` registers global
 * `ipcMain.handle()` listeners per session and `disable()` removes them unconditionally,
 * which throws when enabling blocking on a second session (Incognito or isolated workspace)
 * and breaks cosmetic filtering in the main window when the secondary window closes.
 *
 * This controller tracks partitions independently and ref-counts the shared cosmetic IPC
 * handlers so multiple sessions can enable and detach adblocking safely.
 */
export class AdblockerSessionController {
  private readonly ipc: AdblockerIpcMainLike
  private readonly entries = new Map<string, PartitionEntry>()
  private cosmeticIpcRegistered = false
  private cosmeticBridge: AdblockerCosmeticBridge | null = null

  constructor(ipc: AdblockerIpcMainLike) {
    this.ipc = ipc
  }

  isEnabled(partition: string): boolean {
    return this.entries.has(partition)
  }

  activeCount(): number {
    return this.entries.size
  }

  hasCosmeticIpcRegistered(): boolean {
    return this.cosmeticIpcRegistered
  }

  private isSessionActive(target: unknown): boolean {
    for (const entry of this.entries.values()) {
      if (entry.session === target) return true
    }
    return false
  }

  private hasAnyCosmeticPartition(): boolean {
    for (const entry of this.entries.values()) {
      if (entry.cosmeticEnabled) return true
    }
    return false
  }

  private ensureCosmeticIpc(): void {
    if (this.cosmeticIpcRegistered) return
    this.ipc.handle(ADBLOCKER_INJECT_COSMETIC_CHANNEL, (event, url, msg) => {
      const senderSession = event?.sender?.session
      if (senderSession && !this.isSessionActive(senderSession)) return
      return this.cosmeticBridge?.onInjectCosmeticFilters(
        event,
        url as string,
        msg as CosmeticMessage
      )
    })
    this.ipc.handle(ADBLOCKER_MUTATION_OBSERVER_CHANNEL, (event) => {
      const senderSession = event?.sender?.session
      if (senderSession && !this.isSessionActive(senderSession)) return false
      return this.cosmeticBridge?.onIsMutationObserverEnabled(event) ?? false
    })
    this.cosmeticIpcRegistered = true
  }

  private releaseCosmeticIpcIfUnused(): void {
    if (!this.cosmeticIpcRegistered || this.hasAnyCosmeticPartition()) return
    this.ipc.removeHandler(ADBLOCKER_INJECT_COSMETIC_CHANNEL)
    this.ipc.removeHandler(ADBLOCKER_MUTATION_OBSERVER_CHANNEL)
    this.cosmeticIpcRegistered = false
  }

  enable(
    partition: string,
    targetSession: AdblockerSessionLike,
    createHooks: () => AdblockerSessionHooks,
    cosmetic: AdblockerCosmeticBridge
  ): boolean {
    if (this.entries.has(partition)) return false

    this.cosmeticBridge = cosmetic
    let cosmeticEnabled = false
    const preloadPath = cosmetic.loadCosmeticFilters ? cosmetic.preloadPath : null

    if (preloadPath) {
      const existing = targetSession.getPreloads()
      if (!existing.includes(preloadPath)) {
        targetSession.setPreloads([...existing, preloadPath])
      }
      this.ensureCosmeticIpc()
      cosmeticEnabled = true
    }

    let hooks: AdblockerSessionHooks
    try {
      hooks = createHooks()
    } catch (err) {
      if (cosmeticEnabled && preloadPath) {
        try {
          targetSession.setPreloads(targetSession.getPreloads().filter((p) => p !== preloadPath))
        } catch {
          /* ignore rollback failure */
        }
        this.releaseCosmeticIpcIfUnused()
      }
      throw err
    }

    this.entries.set(partition, {
      session: targetSession,
      hooks,
      cosmeticEnabled,
      preloadPath
    })
    return true
  }

  disable(partition: string): boolean {
    const entry = this.entries.get(partition)
    if (!entry) return false
    this.entries.delete(partition)

    try {
      entry.hooks.removeBeforeRequest()
    } catch {
      /* ignore */
    }
    try {
      entry.hooks.removeHeadersReceived()
    } catch {
      /* ignore */
    }

    if (entry.cosmeticEnabled && entry.preloadPath && !this.isSessionActive(entry.session)) {
      try {
        entry.session.setPreloads(
          entry.session.getPreloads().filter((p) => p !== entry.preloadPath)
        )
      } catch {
        /* session may already be torn down */
      }
    }

    this.releaseCosmeticIpcIfUnused()
    return true
  }
}
