export const MAX_WORKSPACE_TABS = 16

// Native view references remain in the owning main-process window.
export class WorkspaceTabs<T> {
  readonly tabs = new Map<number, T>()
  activeId: number | null = null
  add(id: number, value: T): boolean {
    if (
      !Number.isSafeInteger(id) ||
      id <= 0 ||
      this.tabs.has(id) ||
      this.tabs.size >= MAX_WORKSPACE_TABS
    )
      return false
    this.tabs.set(id, value)
    this.activeId = id
    return true
  }
  select(id: number): T | undefined {
    if (!this.tabs.has(id)) return undefined
    this.activeId = id
    return this.tabs.get(id)
  }
  remove(id: number): T | undefined {
    const value = this.tabs.get(id)
    if (value === undefined) return undefined
    const ids = [...this.tabs.keys()]
    const index = ids.indexOf(id)
    this.tabs.delete(id)
    if (this.activeId === id) this.activeId = ids[index + 1] ?? ids[index - 1] ?? null
    return value
  }
}
