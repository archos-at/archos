'use client'

import { useEffect, useEffectEvent, useRef } from 'react'
import type { Editor } from '@tiptap/core'

const HELD_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'])

/** Enter pressed before anything was found: it takes the first hit once there is one, and is the line break it would have been when the person goes on typing. */
export function useAwaitedEnter(editor: Editor, { isSearching, hasChoices, takeFirst }: { readonly isSearching: boolean; readonly hasChoices: boolean; readonly takeFirst: () => boolean }): void {
  const isAwaited = useRef(false)
  const breakLine = (): void => void editor.commands.keyboardShortcut('Enter')
  const heard = useEffectEvent((event: KeyboardEvent) => {
    const { key, isComposing } = event
    if (HELD_KEYS.has(key)) return
    const isPlain = !(event.ctrlKey || event.metaKey || event.altKey || isComposing)
    const wasAwaited = isAwaited.current
    isAwaited.current = !wasAwaited && isPlain && key === 'Enter' && !event.shiftKey && isSearching && !hasChoices
    if (wasAwaited && isPlain && (key === 'Enter' || key.length === 1)) breakLine()
  })
  const arrived = useEffectEvent(() => {
    if (!isAwaited.current) return
    isAwaited.current = false
    if (!takeFirst()) breakLine()
  })
  useEffect(() => {
    const field = editor.view.dom
    const listen = (event: KeyboardEvent): void => heard(event)
    field.addEventListener('keydown', listen, true)
    return () => field.removeEventListener('keydown', listen, true)
  }, [editor])
  useEffect(() => {
    if (!isSearching) arrived()
  }, [isSearching])
}
