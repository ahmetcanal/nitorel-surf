export type ZenKeyInput = {
  type: string
  key: string
  control?: boolean
  meta?: boolean
  alt?: boolean
  shift?: boolean
  isAutoRepeat?: boolean
}

export function zenKeyAction(
  input: ZenKeyInput,
  active: boolean
): 'toggle' | 'exit' | 'consume' | null {
  if (input.type !== 'keyDown' || input.control || input.meta || input.alt || input.shift)
    return null
  const key = input.key.toLowerCase()
  if (key === 'f8') return input.isAutoRepeat ? 'consume' : 'toggle'
  if (key === 'escape' && active) return input.isAutoRepeat ? 'consume' : 'exit'
  return null
}
