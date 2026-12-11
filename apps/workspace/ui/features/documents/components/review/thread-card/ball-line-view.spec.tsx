import { describe, expect, it } from 'vitest'
import { render, screen } from '@/test-utils'
import { BallLineView } from './ball-line'
import { THREAD_FACE } from './message'

describe('the line that says who has it now', () => {
  it('draws each person on the disc a message’s author has, in their own colour', () => {
    render(
      <BallLineView
        from={{ userId: 'user_me', name: 'Anna Erste' }}
        to={{ userId: 'user_bert', name: 'Bert Zweiter' }}
        ask="fix"
        me={{ userId: 'user_me', name: 'Anna Erste' }}
      />
    )

    const discs = screen.getAllByTestId('person-avatar')
    expect(discs).toHaveLength(2)
    for (const disc of discs) {
      expect(disc).toHaveClass(...THREAD_FACE.split(' '))
      expect(disc.querySelector('[style]')).not.toBeNull()
    }
  })
})
