import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { CommentPin } from './comment-pin'

const INK = 'oklch(0.52 0.16 250)'

describe('CommentPin', () => {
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
