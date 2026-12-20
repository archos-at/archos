import type { KeyboardEvent } from 'react'

export const DICTATION_SHORTCUT = 'Control+Shift+Space Meta+Shift+Space'

export function isDictationShortcut(event: Pick<KeyboardEvent, 'code' | 'key' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'>): boolean {
  const space = event.code === 'Space' || event.key === ' '
  return space && event.shiftKey && (event.ctrlKey || event.metaKey) && !event.altKey
}

export interface ShortcutTarget {
  toggle: () => void
  release: (heldMs: number) => void
}

export function createDictationShortcut(target: () => ShortcutTarget) {
  let pressedAt: number | null = null
  return {
    onKeyDown: (event: KeyboardEvent): boolean => {
      if (!isDictationShortcut(event)) return false
      event.preventDefault()
      if (event.repeat) return true
      pressedAt = performance.now()
      target().toggle()
      return true
    },
    onKeyUp: (event: KeyboardEvent): void => {
      if (pressedAt === null || (event.code !== 'Space' && event.key !== ' ')) return
      const heldMs = performance.now() - pressedAt
      pressedAt = null
      target().release(heldMs)
    },
  }
}
