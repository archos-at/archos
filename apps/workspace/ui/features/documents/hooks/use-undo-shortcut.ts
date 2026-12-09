'use client'

import { useEffect } from 'react'
import { takeLastUndo } from '../lib/last-undo'
import { typingInto } from './use-selection-gestures'

export function isUndoKey(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>): boolean {
  return (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'z'
}

export function useUndoShortcut(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !isUndoKey(event) || typingInto(event.target)) return
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return
      const undo = takeLastUndo()
      if (!undo) return
      event.preventDefault()
      undo()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])
}
