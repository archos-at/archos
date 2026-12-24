import type { NodeViewRendererProps } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { NodeView } from '@tiptap/pm/view'
import { stepsThroughHistory } from './leaving-fields'
import { PageTaskItem } from './page-schema'

/** Ticks the box and nothing else: the caret, the focus and the place a person has scrolled to stay. */
function tickingInPlace(view: NodeView, { editor, getPos }: NodeViewRendererProps): NodeView {
  const item = view.dom as HTMLElement
  const box = item.querySelector('input')
  const label = box?.parentElement
  if (!box || !label) return view
  label.addEventListener('mousedown', (event) => event.preventDefault())
  item.addEventListener(
    'change',
    (event) => {
      const at = getPos()
      if (event.target !== box || !editor.isEditable || at === undefined) return
      event.stopImmediatePropagation()
      editor.view.dispatch(closeHistory(editor.state.tr.setNodeAttribute(at, 'checked', box.checked)))
      if (!editor.view.hasFocus()) box.focus({ preventScroll: true })
    },
    true
  )
  label.addEventListener('keydown', (event) => void stepsThroughHistory(editor, event))
  return { ...view, stopEvent: (event) => event.target instanceof Node && label.contains(event.target) }
}

export const PageTaskBox = PageTaskItem.extend({
  addNodeView() {
    const drawn = this.parent?.()
    return drawn ? (props) => tickingInPlace(drawn(props) as NodeView, props) : null
  },
})
