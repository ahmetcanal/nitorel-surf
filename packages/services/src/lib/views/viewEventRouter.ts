/** Route view events only to the subscribers of the addressed view. */
export class ViewEventRouter<T extends { viewId: string }> {
  private onError: (error: unknown) => void
  private listeners = new Map<string, Set<(event: T) => void>>()
  private disposed = false

  constructor(onError: (error: unknown) => void) {
    this.onError = onError
  }

  subscribe(viewId: string, callback: (event: T) => void): () => void {
    if (this.disposed) return () => {}
    const listener = (event: T) => callback(event)
    const group = this.listeners.get(viewId) ?? new Set<(event: T) => void>()
    group.add(listener)
    this.listeners.set(viewId, group)
    return () => {
      group.delete(listener)
      if (group.size === 0 && this.listeners.get(viewId) === group) {
        this.listeners.delete(viewId)
      }
    }
  }

  dispatch(event: T): void {
    if (this.disposed) return
    const group = this.listeners.get(event.viewId)
    if (!group) return
    for (const listener of [...group]) {
      if (this.disposed || !group.has(listener)) continue
      try {
        listener(event)
      } catch (error) {
        this.onError(error)
      }
    }
  }

  dispose(): void {
    this.disposed = true
    this.listeners.clear()
  }
}
