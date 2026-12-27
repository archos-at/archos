import { useState } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@/test-utils'
import { LONGER_THAN_ANY_EXIT_MS, WhileOpen } from './while-open'

const Counter = ({ name, open }: { name: string; open: boolean }) => {
  const [count, setCount] = useState(0)
  return (
    <button type="button" data-open={open} onClick={() => setCount(count + 1)}>
      {name} {count}
    </button>
  )
}

const View = ({ name }: { name: string | null }) => (
  <WhileOpen value={name}>{(shown, open) => <Counter name={shown} open={open} />}</WhileOpen>
)

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

test('a window is there only once it is asked for', () => {
  const { rerender } = render(<View name={null} />)
  expect(screen.queryByRole('button')).toBeNull()
  rerender(<View name="Ground floor" />)
  expect(screen.getByRole('button')).toHaveAttribute('data-open', 'true')
})

test('it keeps what it shows until it has closed', () => {
  const { rerender } = render(<View name="Ground floor" />)
  rerender(<View name={null} />)
  expect(screen.getByRole('button')).toHaveTextContent('Ground floor')
  expect(screen.getByRole('button')).toHaveAttribute('data-open', 'false')
  act(() => vi.advanceTimersByTime(LONGER_THAN_ANY_EXIT_MS))
  expect(screen.queryByRole('button')).toBeNull()
})

test('it follows what it shows while it stands open', () => {
  const { rerender } = render(<View name="Ground floor" />)
  fireEvent.click(screen.getByRole('button'))
  rerender(<View name="First floor" />)
  expect(screen.getByRole('button')).toHaveTextContent('First floor 1')
})

test('asked for again on its way out, it opens afresh and stays', () => {
  const { rerender } = render(<View name="Ground floor" />)
  fireEvent.click(screen.getByRole('button'))
  rerender(<View name={null} />)
  rerender(<View name="Ground floor" />)
  expect(screen.getByRole('button')).toHaveTextContent('Ground floor 0')
  act(() => vi.advanceTimersByTime(LONGER_THAN_ANY_EXIT_MS * 2))
  expect(screen.getByRole('button')).toHaveAttribute('data-open', 'true')
})
