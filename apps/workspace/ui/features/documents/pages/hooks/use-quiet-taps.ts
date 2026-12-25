import { useEffect } from 'react'
import type { Editor } from '@tiptap/core'
import { NodeSelection, TextSelection, type Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { isCoarsePointer } from '@/components/ui/overlay-focus'

type Tapped = 'link' | 'divider' | 'block' | 'text'

const isWholeBlockAt = (view: EditorView, { clientX, clientY }: PointerEvent): boolean => {
  const inside = view.posAtCoords({ left: clientX, top: clientY })?.inside ?? -1
  return inside >= 0 && view.state.doc.nodeAt(inside)?.isAtom === true
}

function tappedBy(view: EditorView, event: PointerEvent): Tapped {
  const { target } = event
  if (!(target instanceof Element)) return 'text'
  if (target.closest('a[href]')) return 'link'
  if (target.matches('hr')) return 'divider'
  const isOutOfText = target.matches('img') || target.closest('[contenteditable]')?.getAttribute('contenteditable') === 'false'
  return isOutOfText || isWholeBlockAt(view, event) ? 'block' : 'text'
}

/** Under a finger the keyboard comes for text alone: a link only opens, and a picture, a card or a divider is only selected. */
export function useQuietTaps(editor: Editor): void {
  useEffect(() => {
    if (!isCoarsePointer()) return
    const { view } = editor
    const page = view.dom
    let tapped: Tapped = 'text'
    const letKeyboardCome = (): void => page.removeAttribute('inputmode')
    const press = (event: PointerEvent): void => {
      tapped = tappedBy(view, event)
      if (tapped === 'text') letKeyboardCome()
      else if (!view.hasFocus()) page.setAttribute('inputmode', 'none')
    }
    const keepFocusOut = (event: MouseEvent): void => {
      if (tapped === 'divider' || (tapped === 'link' && !view.hasFocus())) event.preventDefault()
    }
    const select = ({ target }: MouseEvent): void => {
      if (tapped === 'divider' && target instanceof Element) {
        const at = view.posAtDOM(target, 0)
        view.focus()
        view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, at)))
      }
      release()
    }
    const release = (): void => {
      if (!view.hasFocus()) letKeyboardCome()
    }
    const write = ({ transaction }: { transaction: Transaction }): void => {
      if (transaction.selection instanceof TextSelection && !transaction.getMeta('pointer')) letKeyboardCome()
    }
    page.addEventListener('pointerdown', press, true)
    page.addEventListener('mousedown', keepFocusOut, true)
    page.addEventListener('click', select)
    page.addEventListener('pointercancel', release)
    page.addEventListener('blur', letKeyboardCome)
    editor.on('selectionUpdate', write)
    return () => {
      letKeyboardCome()
      page.removeEventListener('pointerdown', press, true)
      page.removeEventListener('mousedown', keepFocusOut, true)
      page.removeEventListener('click', select)
      page.removeEventListener('pointercancel', release)
      page.removeEventListener('blur', letKeyboardCome)
      editor.off('selectionUpdate', write)
    }
  }, [editor])
}
