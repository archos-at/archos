import { fireEvent } from '@testing-library/react'
import { vi } from 'vitest'

const PAGE_HEIGHT = 1000

const box = (top: number, height: number) =>
  ({ top, bottom: top + height, height, left: 0, right: 1000, width: 1000, x: 0, y: top, toJSON: () => ({}) }) as DOMRect

const frameOf = (node: Element) => node.closest<HTMLElement>('[data-testid="pdf-scroll"]')
const pageOf = (node: Element) => (node instanceof HTMLElement ? Number(node.dataset.page) : Number.NaN)

export function scrollPdfTo(frame: HTMLElement, page: number): void {
  frame.scrollTop = (page - 1) * PAGE_HEIGHT
  fireEvent.scroll(frame)
}

/** Stacks a PDF view's pages one frame high in its scroll frame while `laidOut()`, so the viewer can say which page it shows. */
export function layOutPdfPages(laidOut: () => boolean = () => true): void {
  const measured = Element.prototype.getBoundingClientRect
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (!laidOut() || !(this instanceof HTMLElement)) return measured.call(this)
    if (this.dataset.testid === 'pdf-scroll') return box(0, PAGE_HEIGHT)
    const frame = frameOf(this)
    const page = pageOf(this)
    if (!frame || !Number.isInteger(page) || page < 1) return measured.call(this)
    return box((page - 1) * PAGE_HEIGHT - frame.scrollTop, PAGE_HEIGHT)
  })
  vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
    const frame = frameOf(this)
    const page = pageOf(this)
    if (frame && Number.isInteger(page)) scrollPdfTo(frame, page)
  })
}
