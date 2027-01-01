import { fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useStateInView } from './use-state-in-view'

const stop = vi.fn()
const glide = vi.hoisted(() => vi.fn())
vi.mock('@/components/motion/glide-scroll', () => ({ glideScrollTo: glide }))

beforeEach(() => {
  vi.useFakeTimers()
  glide.mockReset().mockReturnValue({ stop })
  stop.mockClear()
})
afterEach(() => vi.useRealTimers())

function Card({ state, top }: { state: string; top: number }) {
  return (
    <div style={{ overflowY: 'auto' }} ref={(thread) => void (thread && (thread.getBoundingClientRect = () => new DOMRect(0, 0, 390, 800)))}>
      <div ref={useStateInView<HTMLDivElement>(state)}>
        <p data-card-state="" ref={(line) => void (line && (line.getBoundingClientRect = () => new DOMRect(0, top, 300, 20)))}>
          {state}
        </p>
      </div>
    </div>
  )
}

it('glides to the first line once when it left the view, and lets go when the reader scrolls', () => {
  const { rerender } = render(<Card state="previewed" top={-200} />)
  expect(glide).not.toHaveBeenCalled()
  rerender(<Card state="applied" top={-200} />)
  expect(glide.mock.calls.map(([, top]) => top)).toEqual([-200])
  fireEvent.wheel(window)
  expect(stop).toHaveBeenCalled()
  vi.runAllTimers()
  expect(glide).toHaveBeenCalledTimes(1)
})

it('leaves the thread alone while the first line stands in view', () => {
  const { rerender } = render(<Card state="previewed" top={120} />)
  rerender(<Card state="applied" top={120} />)
  vi.runAllTimers()
  expect(glide).not.toHaveBeenCalled()
})
