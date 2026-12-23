import type { Editor } from '@tiptap/core'

/** Focus never scrolls by itself: what should come into view is scrolled to by name, wherever the caret was last. */
export function focusInPlace(element: HTMLElement): void {
  element.focus = (options) => HTMLElement.prototype.focus.call(element, { preventScroll: true, ...options })
}

/** Where a menu gives the focus back to: the text, with the caret where the menu's choice put it and not where the browser last saw it. */
export const backToText =
  ({ view }: Editor) =>
  (): HTMLElement => {
    view.focus()
    return view.dom
  }
