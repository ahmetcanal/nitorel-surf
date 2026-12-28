const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit'
])

type ContextNodeLike = {
  tagName?: unknown
  type?: unknown
  isContentEditable?: unknown
  getAttribute?: (name: string) => string | null
  parentElement?: ContextNodeLike | null
}

/**
 * Returns true when right-clicking the given element should reach Electron's native/chrome
 * context-menu handler (text inputs, textareas, contenteditable surfaces, or readonly text
 * fields where users still expect Copy / Select All).
 */
export function isEditableContextTarget(target: unknown): boolean {
  let node = target as ContextNodeLike | null | undefined
  while (node && typeof node === 'object') {
    const tag = typeof node.tagName === 'string' ? node.tagName.toUpperCase() : ''
    if (tag === 'TEXTAREA') return true
    if (tag === 'INPUT') {
      const rawType =
        typeof node.type === 'string'
          ? node.type
          : typeof node.getAttribute === 'function'
            ? (node.getAttribute('type') ?? 'text')
            : 'text'
      return !NON_TEXT_INPUT_TYPES.has(rawType.toLowerCase())
    }
    if (node.isContentEditable === true) return true
    if (typeof node.getAttribute === 'function') {
      const ce = node.getAttribute('contenteditable')
      if (ce === '' || ce?.toLowerCase() === 'true' || ce?.toLowerCase() === 'plaintext-only') {
        return true
      }
    }
    node = node.parentElement
  }
  return false
}

/**
 * Allows the browser/Electron context-menu event through when no custom Nitorel context menu
 * handles the click and the user right-clicked an editable field or selected text.
 */
export function shouldAllowNativeContextMenu(target: unknown, selectionText = ''): boolean {
  if (isEditableContextTarget(target)) return true
  return selectionText.trim().length > 0
}
