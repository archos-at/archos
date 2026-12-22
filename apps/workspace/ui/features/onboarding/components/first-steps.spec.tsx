import { describe, expect, test } from 'vitest'
import { render, screen } from '@/test-utils'
import { FirstSteps } from './first-steps'

describe('the first screen of a person without a project', () => {
  test('one button starts the first project, a second invites', () => {
    render(<FirstSteps canCreate canInvite />)
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
    expect(screen.getByRole('link', { name: 'Create the first project' })).toHaveAttribute('href', '/app/projects?new=1')
    expect(screen.getByRole('link', { name: 'Invite colleagues' })).toHaveAttribute('href', '/app/organization/access')
  })

  test('nobody is sent to a page they may not use', () => {
    const { rerender } = render(<FirstSteps canCreate canInvite={false} />)
    expect(screen.queryByRole('link', { name: 'Invite colleagues' })).toBeNull()
    rerender(<FirstSteps canCreate={false} canInvite={false} />)
    expect(screen.queryAllByRole('link')).toEqual([])
    expect(screen.getByTestId('first-steps')).toHaveTextContent('You are not in a project yet')
  })
})
