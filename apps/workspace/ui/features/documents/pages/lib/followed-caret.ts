import type { EditorView } from '@tiptap/pm/view'
import { scrollerOf } from './page-view'

const ACTIONS = ['pointerdown', 'keydown', 'wheel'] as const

function isCaretSeen(view: EditorView): boolean {
  const scroller = scrollerOf(view.dom)
  const frame = scroller === document.documentElement ? { top: 0, bottom: window.innerHeight } : scroller.getBoundingClientRect()
  const { top, bottom } = view.coordsAtPos(view.state.selection.head)
  return bottom > frame.top && top < frame.bottom
}

/** Keeps the caret in sight while something it stands beside takes its room on the page, until the person does something else. */
export function followCaret(view: EditorView): void {
  if (!view.hasFocus() || !isCaretSeen(view)) return
  const grown = new ResizeObserver(() => {
    if (view.isDestroyed) letGo()
    else view.dispatch(view.state.tr.scrollIntoView())
  })
  const letGo = (): void => {
    grown.disconnect()
    for (const action of ACTIONS) window.removeEventListener(action, letGo, true)
  }
  for (const action of ACTIONS) window.addEventListener(action, letGo, { capture: true, passive: true })
  grown.observe(view.dom)
}
