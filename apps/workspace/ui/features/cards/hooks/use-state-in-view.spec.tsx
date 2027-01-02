import { fireEvent, render } from '@testing-library/react'
import { useRef } from 'react'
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
  const card = useRef<HTMLDivElement>(null)
  useStateInView(card, state)
  return (
    <div data-testid="thread" style={{ overflowY: 'auto' }} ref={(thread) => void (thread && (thread.getBoundingClientRect = () => new DOMRect(0, 0, 390, 800)))}>
      <div ref={card}>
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

function Proposal({ state, drawing }: { state: string | null; drawing: DOMRect }) {
  const at = (rect: DOMRect) => (element: Element | null) => void (element && (element.getBoundingClientRect = () => rect))
  const card = useRef<HTMLDivElement>(null)
  useStateInView(card, state)
  return (
    <div style={{ overflowY: 'auto' }} ref={at(new DOMRect(0, 0, 320, 540))}>
      <div ref={card}>
        <p data-card-state="" ref={at(new DOMRect(0, 250, 300, 50))} />
        <svg data-card-look="space" ref={at(drawing)} />
        <div data-pinned="" ref={at(new DOMRect(0, 430, 300, 80))} />
      </div>
    </div>
  )
}

it('brings the drawing of a proposal that arrives out from under its decision, never past its first line', () => {
  const { rerender } = render(<Proposal state={null} drawing={new DOMRect(0, 400, 300, 160)} />)
  rerender(<Proposal state="previewed" drawing={new DOMRect(0, 400, 300, 160)} />)
  vi.runAllTimers()
  expect(glide.mock.calls.map(([, top]) => top)).toEqual([130])
})

it('leaves a proposal where it is whose drawing stands clear', () => {
  const { rerender } = render(<Proposal state={null} drawing={new DOMRect(0, 300, 300, 140)} />)
  rerender(<Proposal state="previewed" drawing={new DOMRect(0, 300, 300, 140)} />)
  vi.runAllTimers()
  expect(glide).not.toHaveBeenCalled()
})

it('leaves the thread alone while the first line stands in view', () => {
  const { rerender } = render(<Card state="previewed" top={120} />)
  rerender(<Card state="applied" top={120} />)
  vi.runAllTimers()
  expect(glide).not.toHaveBeenCalled()
})

it('takes the thread back to where it stood when a card that got shorter pulled it up', () => {
  const shorter = (element: HTMLDivElement | null): void => void (element && (element.parentElement!.scrollTop = 463))
  const Thread = ({ state }: { state: string }) => {
    const card = useRef<HTMLDivElement>(null)
    useStateInView(card, state)
    return (
      <div data-testid="thread" style={{ overflowY: 'auto' }}>
        <div ref={card}>{state === 'applied' && <div ref={(element) => shorter(element && (element.parentElement as HTMLDivElement))} />}</div>
      </div>
    )
  }
  const { rerender, getByTestId } = render(<Thread state="previewed" />)
  const thread = getByTestId('thread')
  thread.scrollTop = 532
  fireEvent.scroll(thread)
  rerender(<Thread state="applied" />)
  expect(thread.scrollTop).toBe(532)
})
