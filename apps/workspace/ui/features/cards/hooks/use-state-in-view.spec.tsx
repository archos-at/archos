import { fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useStateInView } from './use-state-in-view'

const resized: (() => void)[] = []
const scrolled = vi.fn()

beforeEach(() => {
  resized.length = 0
  scrolled.mockClear()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly told: () => void) {}
      observe = () => void resized.push(this.told)
      disconnect = () => void resized.splice(0)
    }
  )
  Element.prototype.scrollIntoView = scrolled
})
afterEach(() => vi.unstubAllGlobals())

function Card({ state }: { state: string }) {
  return (
    <div ref={useStateInView<HTMLDivElement>(state)}>
      <p data-card-state="">{state}</p>
    </div>
  )
}

it('holds the first line in view while the card finds its height, until the reader scrolls', () => {
  const { rerender } = render(<Card state="previewed" />)
  expect(scrolled).not.toHaveBeenCalled()
  rerender(<Card state="applied" />)
  const atOnce = scrolled.mock.calls.length
  expect(atOnce).toBeGreaterThan(0)
  resized.forEach((told) => told())
  expect(scrolled.mock.calls.length).toBeGreaterThan(atOnce)
  fireEvent.wheel(window)
  expect(resized).toEqual([])
})
