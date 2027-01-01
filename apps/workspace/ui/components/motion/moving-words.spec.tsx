import { act } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { fireEvent, render, screen } from '@/test-utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

const Glyph = () => <svg data-testid="glyph" />

afterEach(() => {
  vi.useRealTimers()
})

const press = () => fireEvent.click(screen.getByRole('button'))

const moving = () => screen.getByRole('button').querySelector('.animate-text-lands')

test('words that change without a press on the button are simply there', () => {
  const { rerender } = render(<Button>Show all 12</Button>)
  rerender(<Button>Show all 9</Button>)
  expect(screen.getByRole('button').innerHTML).toBe('Show all 9')
})

test('words the press on the button brings rise into place, and the next ones do not', () => {
  const onClick = vi.fn()
  const { rerender } = render(<Button onClick={onClick}>Save</Button>)
  press()
  expect(onClick).toHaveBeenCalledTimes(1)
  rerender(<Button onClick={onClick}>Saved</Button>)
  expect(screen.getByText('Saved')).toHaveClass('animate-text-lands')
  rerender(<Button onClick={onClick}>Save</Button>)
  expect(moving()).toBeNull()
})

test('a press that brought no words is forgotten, so words that arrive later stand still', () => {
  vi.useFakeTimers()
  const { rerender } = render(<Button>Open</Button>)
  press()
  act(() => {
    vi.advanceTimersByTime(2000)
  })
  rerender(<Button>Open 3</Button>)
  expect(moving()).toBeNull()
})

test('words of several pieces move as one, and the glyph beside them stays the same element', () => {
  const button = (count: number) => <Button><Glyph /> Delete {count}</Button>
  const { rerender } = render(button(1))
  const glyph = screen.getByTestId('glyph')
  press()
  rerender(button(2))
  expect(screen.getByText('Delete 2')).toHaveClass('animate-text-lands')
  expect(screen.getByTestId('glyph')).toBe(glyph)
  rerender(button(3))
  expect(screen.getByTestId('glyph')).toBe(glyph)
})

test('a button that goes to work without other words moves nothing', () => {
  const { rerender } = render(<Button>Save</Button>)
  press()
  rerender(<Button loading>Save</Button>)
  expect(moving()).toBeNull()
})

test('a badge never moves its words', () => {
  const { rerender, container } = render(<Badge>Open</Badge>)
  rerender(<Badge>Closed</Badge>)
  expect(screen.getByText('Closed')).toBe(container.querySelector('[data-slot="badge"]'))
  expect(container.querySelector('.animate-text-lands')).toBeNull()
})
