import { useEffect } from 'react'
import type { Editor } from '@tiptap/core'
import { citationMarkerBeside } from '@/features/chat/cited-source'

/** A finger beside the number of a source means the number while the page is read, and the text while somebody is writing in it. */
export function useNumberTaps(editor: Editor): void {
  useEffect(() => {
    const page = editor.view.dom
    let meant: HTMLButtonElement | null = null
    const press = (event: PointerEvent): void => {
      meant = editor.view.hasFocus() ? null : citationMarkerBeside(page, event)
    }
    const keepFocusOut = (event: MouseEvent): void => {
      if (!meant) return
      event.preventDefault()
      event.stopPropagation()
    }
    const open = (event: MouseEvent): void => {
      const number = meant
      if (!number) return
      meant = null
      event.preventDefault()
      event.stopPropagation()
      number.click()
    }
    page.addEventListener('pointerdown', press, true)
    page.addEventListener('mousedown', keepFocusOut, true)
    page.addEventListener('click', open, true)
    return () => {
      page.removeEventListener('pointerdown', press, true)
      page.removeEventListener('mousedown', keepFocusOut, true)
      page.removeEventListener('click', open, true)
    }
  }, [editor])
}
