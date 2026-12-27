'use client'

import { useEffect } from 'react'
import type { Editor } from '@tiptap/core'
import type { EditorProps } from '@tiptap/pm/view'
import { isCoarsePointer } from '@/components/ui/overlay-focus'
import { scrollerOf } from '../lib/page-view'

/** The end of the view that the bar over the keyboard stands on, with a gap above it. */
export const BAR_ROOM = 96
const LINE_ROOM = 32

const roomIn = (height: number): number => Math.min(BAR_ROOM, Math.max(0, height - LINE_ROOM))

/** Every scroll to the caret ends above the bar, which only a finger gets to see. */
export const roomForBar = (): Pick<EditorProps, 'scrollThreshold' | 'scrollMargin'> => {
  if (!isCoarsePointer()) return {}
  const room = { top: 5, right: 0, bottom: BAR_ROOM, left: 0 }
  return { scrollThreshold: room, scrollMargin: room }
}

const fieldIn = (scroller: HTMLElement): Element | null => {
  const { activeElement: active } = document
  return active?.matches('input, textarea') && scroller.contains(active) ? active : null
}

/** The caret somebody sees stays in sight: when the keyboard takes its part of the view, when the phone is turned, and when a tap puts it behind the bar. */
export function useCaretInView(editor: Editor): void {
  useEffect(() => {
    if (!isCoarsePointer()) return
    const scroller = scrollerOf(editor.view.dom)
    let { clientHeight: height, clientWidth: width } = scroller
    let frame = 0
    const bottomOfCaret = (): number => editor.view.coordsAtPos(editor.state.selection.head).bottom - scroller.getBoundingClientRect().top
    const fitRoom = (): void =>
      void editor.view.someProp('scrollThreshold', (room) => {
        if (typeof room === 'object') room.bottom = roomIn(height)
      })
    const show = (): void => editor.view.dispatch(editor.state.tr.scrollIntoView())
    const leaveBar = (): void => {
      frame = 0
      if (editor.isDestroyed || !editor.isFocused || !editor.state.selection.empty) return
      const bottom = bottomOfCaret()
      if (bottom > height - roomIn(height) && bottom <= height) show()
    }
    const settle = (): void => {
      if (frame === 0) frame = requestAnimationFrame(leaveBar)
    }
    const resized = new ResizeObserver(() => {
      const before = height
      const isTurned = scroller.clientWidth !== width
      ;({ clientHeight: height, clientWidth: width } = scroller)
      fitRoom()
      if (height >= before && !isTurned) return
      const field = fieldIn(scroller)
      if (field) field.scrollIntoView({ block: 'nearest', behavior: 'instant' })
      else if (editor.isFocused && (isTurned || bottomOfCaret() <= before)) show()
    })
    fitRoom()
    resized.observe(scroller)
    editor.on('focus', settle)
    editor.on('selectionUpdate', settle)
    return () => {
      resized.disconnect()
      cancelAnimationFrame(frame)
      editor.off('focus', settle)
      editor.off('selectionUpdate', settle)
    }
  }, [editor])
}
