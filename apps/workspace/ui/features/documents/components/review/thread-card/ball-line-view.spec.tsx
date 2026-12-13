import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@/test-utils'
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
      expect(disc.querySelector('.bg-desk')).toBeNull()
    }
  })

  it('names the one who keeps it once, with no arrow back to them, so an empty draft reads „You · fix“', () => {
    const me = { userId: 'user_me', name: 'Anna Erste' }
    render(<BallLineView from={me} to={me} ask="fix" me={me} />)

    const line = screen.getByTestId('thread-ball')
    expect(screen.getAllByTestId('person-avatar')).toHaveLength(1)
    expect(within(line).getAllByText('You')).toHaveLength(1)
    expect(line).toHaveTextContent(/You · fix$/)
    expect(screen.queryByLabelText('to')).toBeNull()
  })
})
