import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { CommentPin } from './comment-pin'
import { PlaceDot } from './place-dot'

describe('PlaceDot', () => {
  it('is round with no tip, so it never reads as a note a person left', () => {
    const { container } = render(
      <>
        <PlaceDot mark={1} onPlan />
        <CommentPin as="span" number={1} />
      </>
    )
    expect(container.querySelector('[data-slot="place-dot"]')?.className).not.toMatch(/rounded-(bl|br|tl|tr)-none/)
    expect(container.querySelector('[data-slot="comment-pin"]')?.className).toMatch(/rounded-bl-none/)
  })
})
