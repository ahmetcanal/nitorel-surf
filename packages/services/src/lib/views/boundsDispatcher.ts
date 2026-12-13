export type ViewBounds = { x: number; y: number; width: number; height: number }

function sameBounds(a: ViewBounds | undefined, b: ViewBounds): boolean {
  return !!a && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

/** Serialize resize IPC and keep only the latest pending geometry. */
export class BoundsDispatcher {
  private send: (bounds: ViewBounds) => Promise<void>
  private onError: (error: unknown) => void
  private pending: ViewBounds | undefined
  private applied: ViewBounds | undefined
  private running = false
  private disposed = false

  constructor(
    send: (bounds: ViewBounds) => Promise<void>,
    onError: (error: unknown) => void
  ) {
    this.send = send
    this.onError = onError
  }

  submit(bounds: ViewBounds): void {
    if (this.disposed) return
    this.pending = { ...bounds }
    if (!this.running) void this.flush()
  }

  private async flush(): Promise<void> {
    this.running = true
    try {
      while (!this.disposed && this.pending) {
        const next = this.pending
        this.pending = undefined
        if (sameBounds(this.applied, next)) continue
        try {
          await this.send(next)
          if (!this.disposed) this.applied = next
        } catch (error) {
          this.applied = undefined
          if (!this.disposed) this.onError(error)
        }
      }
    } finally {
      this.running = false
    }
  }

  dispose(): void {
    this.disposed = true
    this.pending = undefined
    this.applied = undefined
  }
}
