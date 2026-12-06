import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { CommentPin } from './comment-pin'

const INK = 'oklch(0.52 0.16 250)'

describe('CommentPin', () => {
  it('fills with its ink when it waits on the viewer', () => {
    render(<CommentPin number={3} color={INK} forYou aria-label="pin" />)
    const pin = screen.getByRole('button', { name: 'pin' })
    expect(pin).toHaveAttribute('data-for-you', 'true')
    expect(pin).toHaveStyle({ backgroundColor: INK })
    expect(pin).toHaveClass('text-white')
  })

  it('stays white with an ink edge when it waits on someone else', () => {
    render(<CommentPin number={3} color={INK} aria-label="pin" />)
    const pin = screen.getByRole('button', { name: 'pin' })
    expect(pin).not.toHaveAttribute('data-for-you')
    expect(pin).toHaveClass('bg-white')
  })

  it('takes the pressed grey for an agent proposal that waits on the viewer, keeping its dashed edge', () => {
    render(<CommentPin number={18} proposed forYou aria-label="pin" />)
    const pin = screen.getByRole('button', { name: 'pin' })
    expect(pin).toHaveClass('bg-paper-pressed', 'border-dashed', 'text-neutral-900')
    expect(pin).not.toHaveClass('text-white')
  })

  it('draws what the agent found dashed and pressed grey while it waits on the viewer, taken over or not', () => {
    render(<CommentPin number={5} found forYou aria-label="pin" />)
    const pin = screen.getByRole('button', { name: 'pin' })
    expect(pin).toHaveClass('bg-paper-pressed', 'border-dashed')
    expect(pin).not.toHaveAttribute('data-proposed')
  })

  it('shrinks to a dot outside the open group, keeping its fill', () => {
    render(<CommentPin number={7} color={INK} forYou outside aria-label="pin" />)
    const pin = screen.getByRole('button', { name: 'pin' })
    expect(pin).toHaveAttribute('data-outside', 'true')
    expect(pin).toHaveClass('size-1.5', 'opacity-50')
    expect(pin).toHaveStyle({ backgroundColor: INK })
    expect(pin).toHaveTextContent('')
  })

  it('does not fill once it is done or when it is a ghost from an earlier revision', () => {
    render(
      <>
        <CommentPin number={1} color={INK} forYou done aria-label="done" />
        <CommentPin number={2} color={INK} forYou ghost aria-label="ghost" />
      </>
    )
    expect(screen.getByRole('button', { name: 'done' })).not.toHaveAttribute('data-for-you')
    expect(screen.getByRole('button', { name: 'ghost' })).not.toHaveAttribute('data-for-you')
  })
})
