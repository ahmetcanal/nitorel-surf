import { isMac } from '@deta/utils'
import { ShortcutPriority } from './shortcutsManager'

interface KeyboardShortcut {
  id: string
  combo: string
  key: string
  modifiers: string[]
  handler: () => boolean
  priority: ShortcutPriority
}

function splitKeyCombo(combo: string): string[] {
  const parts = combo.split('+')
  const modifiers: string[] = []
  let key = ''

  // Handle the case where the actual key is '+' (e.g., "Cmd++")
  // This results in an empty string at the end of the split array
  if (parts[parts.length - 1] === '' && parts.length > 1) {
    // The key is '+', so remove the last empty string
    parts.pop()
    key = '+'

    // All remaining non-empty parts are modifiers
    modifiers.push(...parts.filter((p) => p !== ''))
  } else {
    // Normal case: last part is the key, rest are modifiers
    key = parts[parts.length - 1]
    modifiers.push(...parts.slice(0, -1).filter((p) => p !== ''))
  }

  return [...modifiers, key]
}

export class KeyboardManager {
  private shortcuts: KeyboardShortcut[] = []
  private idCounter = 0

  private generateId(): string {
    return `shortcut_${this.idCounter++}`
  }

  private parseKeyCombo(combo: string): { key: string; modifiers: string[] } {
    const parts = splitKeyCombo(combo)
    const key = parts.pop()!.toLowerCase()
    const modifiers = parts
      .map((mod) => mod.toLowerCase())
      .map((mod) => {
        if (mod !== 'cmdorctrl') return mod
        if (isMac()) return 'meta'
        else return 'ctrl'
      })
    return { key, modifiers }
  }

  private matchesParsed(
    pressedKey: string,
    pressedMeta: boolean,
    pressedCtrl: boolean,
    pressedAlt: boolean,
    pressedShift: boolean,
    activeModifierCount: number,
    shortcut: KeyboardShortcut
  ): boolean {
    if (pressedKey !== shortcut.key) return false
    if (activeModifierCount !== shortcut.modifiers.length) return false

    for (let i = 0; i < shortcut.modifiers.length; i++) {
      const mod = shortcut.modifiers[i]
      if (mod === 'meta' && !pressedMeta) return false
      if (mod === 'ctrl' && !pressedCtrl) return false
      if (mod === 'alt' && !pressedAlt) return false
      if (mod === 'shift' && !pressedShift) return false
    }

    return true
  }

  handleKeyDown = (event: KeyboardEvent): void => {
    const shortcuts = this.shortcuts
    if (shortcuts.length === 0) return

    const pressedKey = event.key.toLowerCase()
    const mac = isMac()
    const pressedCtrl = mac && event.metaKey ? false : event.ctrlKey
    const pressedMeta = !mac && event.metaKey && event.ctrlKey ? false : event.metaKey
    const pressedAlt = event.altKey
    const pressedShift = event.shiftKey
    const activeModifierCount =
      (pressedMeta ? 1 : 0) + (pressedCtrl ? 1 : 0) + (pressedAlt ? 1 : 0) + (pressedShift ? 1 : 0)

    for (let i = 0; i < shortcuts.length; i++) {
      const shortcut = shortcuts[i]
      if (
        this.matchesParsed(
          pressedKey,
          pressedMeta,
          pressedCtrl,
          pressedAlt,
          pressedShift,
          activeModifierCount,
          shortcut
        )
      ) {
        const wasHandled = shortcut.handler()
        if (wasHandled) {
          event.preventDefault()
          event.stopPropagation()
          break
        }
      }
    }
  }

  register(
    combo: string,
    handler: () => boolean,
    priority: ShortcutPriority = ShortcutPriority.Normal
  ): () => void {
    const id = this.generateId()
    const { key, modifiers } = this.parseKeyCombo(combo)
    const shortcut: KeyboardShortcut = {
      id,
      combo,
      key,
      modifiers,
      handler,
      priority
    }

    this.shortcuts.push(shortcut)
    this.shortcuts.sort((a, b) => b.priority - a.priority)

    // Return unregister function
    return () => {
      this.shortcuts = this.shortcuts.filter((s) => s.id !== id)
    }
  }
}

// Singleton instance
let instance: KeyboardManager | null = null

export function createKeyboardManager(): KeyboardManager {
  if (!instance) {
    instance = new KeyboardManager()
  }
  return instance
}

// Hook for use in Svelte components
export function useKeyboardManager(): KeyboardManager {
  if (!instance) {
    throw new Error('KeyboardManager has not been initialized. Call createKeyboardManager first.')
  }
  return instance
}
