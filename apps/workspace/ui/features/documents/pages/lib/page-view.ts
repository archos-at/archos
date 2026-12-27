import type { EditorView } from '@tiptap/pm/view'
import type { BlockRun } from './block-selection'

const ONE_THIRD = 1 / 3

export function scrollerOf(element: Element): HTMLElement {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent
  return document.documentElement
}

function heightOf(view: EditorView, { from, to }: BlockRun): { readonly top: number; readonly bottom: number } {
  const size = view.state.doc.content.size
  const [start, end] = [view.coordsAtPos(Math.min(from, size), 1), view.coordsAtPos(Math.min(to, size), -1)]
  return { top: Math.min(start.top, end.top), bottom: Math.max(start.bottom, end.bottom) }
}

/** Scrolls to the first of these places, and leaves the view alone where one of them is on screen. */
export function showPlaces(view: EditorView, places: readonly BlockRun[]): void {
  const scroller = scrollerOf(view.dom)
  const isWhole = scroller === document.documentElement
  const frame = scroller.getBoundingClientRect()
  const [top, bottom] = isWhole ? [0, window.innerHeight] : [Math.max(frame.top, 0), Math.min(frame.bottom, window.innerHeight)]
  const heights = places.map((place) => heightOf(view, place))
  const first = heights[0]
  if (!first || heights.some((place) => place.bottom > top && place.top < bottom)) return
  scroller.scrollBy({ top: first.top - top - (bottom - top) * ONE_THIRD, behavior: 'instant' })
}

/** Brings a block into view by as little as it takes. */
export function showBlock(view: EditorView, at: number): void {
  const element = view.nodeDOM(at)
  if (element instanceof HTMLElement) element.scrollIntoView({ block: 'nearest', behavior: 'instant' })
}
