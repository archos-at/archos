import { useRef } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { MovingRows } from './moving-rows'

const ROW = 20
const travelled: Array<[string | null, unknown]> = []

beforeEach(() => {
  travelled.length = 0
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const place = this.parentElement?.tagName === 'UL' ? [...this.parentElement.children].indexOf(this) : 0
    return new DOMRect(0, place * ROW, 100, ROW)
  })
  Element.prototype.animate = vi.fn(function (this: Element, frames: Keyframe[]) {
    travelled.push([this.textContent, frames[0]?.transform])
    return { cancel: vi.fn() } as unknown as Animation
  }) as unknown as typeof Element.prototype.animate
})

afterEach(() => {
  vi.restoreAllMocks()
  delete (Element.prototype as Partial<Element>).animate
})

function List({ rows, order = rows.join() }: { rows: string[]; order?: string }) {
  const list = useRef<HTMLUListElement>(null)
  return (
    <ul ref={list}>
      <MovingRows listRef={list} order={order}>
        {rows.map((row) => (
          <li key={row}>{row}</li>
        ))}
      </MovingRows>
    </ul>
  )
}

test('each row that changed its place starts from the old one', () => {
  const { rerender } = render(<List rows={['a', 'b', 'c']} />)
  rerender(<List rows={['c', 'a', 'b']} />)
  expect(travelled).toEqual([
    ['c', 'translate(0px, 40px)'],
    ['a', 'translate(0px, -20px)'],
    ['b', 'translate(0px, -20px)'],
  ])
  expect(screen.getAllByRole('listitem').map((row) => row.textContent)).toEqual(['c', 'a', 'b'])
})

test('a row that is new has no old place to come from, and one that stayed does not move', () => {
  const { rerender } = render(<List rows={['a', 'b']} />)
  rerender(<List rows={['a', 'b', 'c']} />)
  expect(travelled).toEqual([])
})

test('a change that is not one of the order moves nothing', () => {
  const { rerender } = render(<List rows={['a', 'b']} order="same" />)
  rerender(<List rows={['b', 'a']} order="same" />)
  expect(travelled).toEqual([])
})
