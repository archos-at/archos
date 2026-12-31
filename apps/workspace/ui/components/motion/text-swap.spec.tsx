import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen } from '@/test-utils'
import { TextSwap } from './text-swap'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

const settle = () => act(() => void vi.advanceTimersByTime(500))

test('the first words are simply there, the next ones rise into their place', () => {
  const { rerender } = render(<TextSwap>Save</TextSwap>)
  expect(screen.getByText('Save')).not.toHaveClass('animate-text-lands')
  rerender(<TextSwap>Saved</TextSwap>)
  expect(screen.queryByText('Save')).toBeNull()
  expect(screen.getByText('Saved')).toHaveClass('animate-text-lands')
})

test('a number that falls comes from above, one that grows from below', () => {
  const { rerender } = render(<TextSwap>{3}</TextSwap>)
  rerender(<TextSwap>{2}</TextSwap>)
  expect(screen.getByText('2').style.getPropertyValue('--text-lands-from')).toBe('-0.3em')
  settle()
  rerender(<TextSwap>{5}</TextSwap>)
  expect(screen.getByText('5').style.getPropertyValue('--text-lands-from')).toBe('')
})

test('a value that keeps changing stands still, and moves again once it has rested', () => {
  const { rerender } = render(<TextSwap>100 %</TextSwap>)
  rerender(<TextSwap>110 %</TextSwap>)
  rerender(<TextSwap>120 %</TextSwap>)
  expect(screen.getByText('120 %')).not.toHaveClass('animate-text-lands')
  settle()
  rerender(<TextSwap>100 %</TextSwap>)
  expect(screen.getByText('100 %')).toHaveClass('animate-text-lands')
})
