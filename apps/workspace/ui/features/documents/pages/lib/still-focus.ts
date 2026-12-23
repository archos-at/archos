/** Focus never scrolls by itself: what should come into view is scrolled to by name, wherever the caret was last. */
export function focusInPlace(element: HTMLElement): void {
  element.focus = (options) => HTMLElement.prototype.focus.call(element, { preventScroll: true, ...options })
}
