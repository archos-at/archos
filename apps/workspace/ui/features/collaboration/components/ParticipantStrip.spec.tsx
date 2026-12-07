import { describe, expect, test, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@/test-utils'

import type { ResourceAccessEntry, ResourceRole } from '@/lib/sharing/types'
import { ParticipantStrip, sortByRoleThenName } from './ParticipantStrip'

const entry = (
  userId: string,
  name: string,
  role: ResourceRole,
  profilePictureUrl: string | null = null,
): ResourceAccessEntry => ({
  person: { userId, name, email: `${userId}@example.com`, profilePictureUrl },
  role,
  reason: 'grant',
  grantedBy: null,
})

const ROSTER = [
  entry('u-zoe', 'Zoe Vogel', 'viewer'),
  entry('u-markus', 'Markus Hofer', 'collaborator'),
  entry('u-matthias', 'Matthias Bigl', 'owner'),
  entry('u-anna', 'Anna Weber', 'collaborator'),
]

describe('ParticipantStrip — the stack', () => {
  test('orders owners first, then the role ladder, then name', () => {
    render(<ParticipantStrip entries={ROSTER} onOpen={vi.fn()} />)

    const initials = screen
      .getAllByTestId('person-avatar')
      .map((avatar) => avatar.textContent?.trim())

    expect(initials).toEqual(['MB', 'AW', 'MH', 'ZV'])
  })

  test('collapses the tail into a +N bubble', () => {
    const many = [...ROSTER, entry('u-klaus', 'Klaus Berger', 'viewer'), entry('u-eva', 'Eva Ritter', 'viewer')]
    render(<ParticipantStrip entries={many} onOpen={vi.fn()} />)

    expect(screen.getAllByTestId('person-avatar')).toHaveLength(4)
    expect(screen.getByTestId('avatar-stack-overflow')).toHaveTextContent('+2')
  })
})

describe('ParticipantStrip — opening the overview', () => {
  test('hovering a face reveals the name and what they may do', async () => {
    const user = userEvent.setup()
    render(<ParticipantStrip entries={ROSTER} currentUserId="u-matthias" onOpen={vi.fn()} />)

    await user.hover(screen.getByText('AW'))

    const tooltip = await screen.findByRole('tooltip')
    expect(tooltip).toHaveTextContent('Anna Weber')
    expect(tooltip).toHaveTextContent('Can contribute')
  })
})

describe('sortByRoleThenName', () => {
  test('does not mutate its input (the roster comes straight from the server state)', () => {
    const input = [...ROSTER]
    sortByRoleThenName(input)
    expect(input.map((item) => item.person.userId)).toEqual(ROSTER.map((item) => item.person.userId))
  })
})
