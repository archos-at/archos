import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { CommentPin } from './comment-pin'

const INK = 'oklch(0.52 0.16 250)'
const PERSON = 'var(--paper-ink-of-user_anna)'

describe('CommentPin', () => {
  it('fills ochre when it waits on the viewer, „Sie sind dran“, and keeps the person\'s ink as its edge', () => {
    render(
      <>
        <CommentPin number={1} color={PERSON} forYou aria-label="yours" />
        <CommentPin number={2} color={PERSON} forYou active aria-label="yours, open" />
        <CommentPin number={3} color={PERSON} active aria-label="theirs, open" />
        <CommentPin number={4} color={PERSON} aria-label="theirs" />
      </>
    )
    for (const name of ['yours', 'yours, open']) {
      const pin = screen.getByRole('button', { name })
      expect(pin.style.backgroundColor).toBe('var(--paper-turn)')
      expect(pin.style.borderColor).toBe(PERSON)
    }
    expect(screen.getByRole('button', { name: 'theirs, open' }).style.backgroundColor).toBe(PERSON)
    expect(screen.getByRole('button', { name: 'theirs' }).style.backgroundColor).toBe('')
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

  it('draws a draft as the pin in its author\'s ink, hollow, with no „+“ that reads as „add“', () => {
    const { container } = render(<CommentPin as="span" color={PERSON} pending />)

    const pin = container.querySelector('[data-slot="comment-pin"]') as HTMLElement
    expect(pin).toHaveAttribute('data-pending')
    expect(pin.style.borderColor).toBe(PERSON)
    expect(pin.style.backgroundColor).toBe('')
    expect(pin).toHaveClass('bg-white', 'rounded-bl-none')
    expect(pin.querySelector('svg')).toBeNull()
    expect(pin).toHaveTextContent('')
  })
})
