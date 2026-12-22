import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@/test-utils'
import { BallLineView } from './ball-line'

describe('the line that says who has it now', () => {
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
