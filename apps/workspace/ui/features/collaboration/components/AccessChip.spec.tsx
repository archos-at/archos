import { describe, expect, test } from 'vitest'
import { render, screen } from '@/test-utils'

import type { ResourceAccessEntry } from '@/lib/sharing/types'
import { AccessChip, namedAudienceCount } from './AccessChip'

const person = (userId: string, name: string) => ({
  userId,
  name,
  email: `${userId}@example.com`,
  profilePictureUrl: null,
})

const entry = (
  userId: string,
  role: ResourceAccessEntry['role'],
  reason: ResourceAccessEntry['reason'],
): ResourceAccessEntry => ({
  person: person(userId, userId),
  role,
  reason,
  grantedBy: null,
})

describe('AccessChip', () => {
  test('project and organization state the blanket rule, ignoring any count', () => {
    const { rerender } = render(<AccessChip visibility="project" sharedWith={7} />)
    expect(screen.getByTestId('access-chip')).toHaveTextContent('Project')

    rerender(<AccessChip visibility="organization" sharedWith={7} />)
    expect(screen.getByTestId('access-chip')).toHaveTextContent('Organization')
  })

  test('announces itself as a labelled indicator', () => {
    render(<AccessChip visibility="project" />)

    expect(screen.getByRole('img', { name: 'Access: Project' })).toBeInTheDocument()
  })
})

describe('namedAudienceCount', () => {
  test('counts explicit grants and the creator, excluding the reader', () => {
    const entries = [
      entry('me', 'owner', 'creator'),
      entry('anna', 'collaborator', 'grant'),
      entry('markus', 'viewer', 'grant'),
    ]

    expect(namedAudienceCount(entries, 'me')).toBe(2)
  })

  test('ignores visibility-derived rows — those are the blanket rule, not an audience', () => {
    const entries = [
      entry('me', 'owner', 'creator'),
      entry('anna', 'collaborator', 'visibility-project'),
      entry('klaus', 'collaborator', 'visibility-organization'),
    ]

    expect(namedAudienceCount(entries, 'me')).toBe(0)
  })
})
