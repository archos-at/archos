import { describe, expect, test } from 'vitest'
import { render, screen } from '@/test-utils'
import { FirstSteps } from './first-steps'

describe('the first screen of a person without a project', () => {
  test('one button starts the first project, a second invites', () => {
    render(<FirstSteps canCreate canInvite addedBy={null} />)
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
    expect(screen.getByRole('link', { name: 'Create the first project' })).toHaveAttribute('href', '/app/projects?new=1')
    expect(screen.getByRole('link', { name: 'Invite colleagues' })).toHaveAttribute('href', '/app/organization/access')
  })

  test('nobody is sent to a page they may not use', () => {
    const { rerender } = render(<FirstSteps canCreate canInvite={false} addedBy={null} />)
    expect(screen.queryByRole('link', { name: 'Invite colleagues' })).toBeNull()
    rerender(<FirstSteps canCreate={false} canInvite={false} addedBy={null} />)
    expect(screen.queryAllByRole('link')).toEqual([])
    expect(screen.getByTestId('first-steps')).toHaveTextContent('You are not in a project yet')
  })

  test('an office that has projects sends them to a colleague first, their own project second', () => {
    const { rerender } = render(<FirstSteps canCreate canInvite={false} addedBy={['Anna Erste', 'Carl Dritter']} />)
    const steps = screen.getByTestId('first-steps')
    expect(steps).toHaveTextContent('Ask Anna Erste or Carl Dritter to add you')
    expect(screen.queryAllByRole('listitem')).toEqual([])
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(['Create your own project'])
    rerender(<FirstSteps canCreate={false} canInvite={false} addedBy={[]} />)
    expect(steps).toHaveTextContent('Ask someone who manages the office')
    expect(screen.queryAllByRole('link')).toEqual([])
  })
})
