import { describe, expect, test } from 'vitest'
import { render, screen, within } from '@/test-utils'

import type {
  AccessReason,
  ResourceAccessEntry,
  ResourceRole,
  ResourceSharingState,
  ResourceVisibility,
} from '@/lib/sharing/types'
import { AccessOverview } from './AccessOverview'

const entry = (
  userId: string,
  name: string,
  role: ResourceRole,
  reason: AccessReason,
  grantedBy: string | null = null,
): ResourceAccessEntry => ({
  person: { userId, name, email: `${userId}@example.com`, profilePictureUrl: null },
  role,
  reason,
  grantedBy,
})

const state = (
  overrides: Partial<ResourceSharingState> = {},
  visibility: ResourceVisibility = 'private',
): ResourceSharingState => ({
  resourceType: 'conversation',
  resourceId: 'c1',
  visibility,
  allowedVisibilities: ['private', 'project'],
  myRole: 'owner',
  canManage: true,
  canEscalate: false,
  shared: true,
  entries: [
    entry('u-matthias', 'Matthias Bigl', 'owner', 'creator'),
    entry('u-anna', 'Anna Weber', 'collaborator', 'grant', 'u-matthias'),
    entry('u-zoe', 'Zoe Vogel', 'viewer', 'grant', 'u-unknown'),
  ],
  ...overrides,
})

describe('AccessOverview — the blanket rule', () => {
  test('states the rule, its consequence in plain words, and the head count', () => {
    render(<AccessOverview state={state()} currentUserId="u-matthias" />)

    expect(screen.getByTestId('access-chip')).toHaveTextContent('Shared with 2')
    expect(screen.getByText('3 people')).toBeInTheDocument()
    expect(screen.getByText('Only the people listed here.')).toBeInTheDocument()
    expect(screen.queryByTestId('access-derived')).toBeNull()
  })

  test('a project-wide thread says the project can read it too', () => {
    render(
      <AccessOverview
        state={state({ visibility: 'project' })}
        currentUserId="u-matthias"
      />,
    )

    expect(screen.getByTestId('access-chip')).toHaveTextContent('Project')
    expect(
      screen.getByText('Everyone in this project can also read and contribute.'),
    ).toBeInTheDocument()
  })

  test('an organization-wide thread says so', () => {
    render(<AccessOverview state={state({ visibility: 'organization' })} />)

    expect(
      screen.getByText('Everyone in your organization can also read and contribute.'),
    ).toBeInTheDocument()
  })
})

describe('AccessOverview — the named exceptions', () => {
  test('groups people by what they may do', () => {
    render(<AccessOverview state={state()} currentUserId="u-matthias" />)

    expect(screen.getByText('Owners')).toBeInTheDocument()
    expect(screen.getByText('Can contribute')).toBeInTheDocument()
    expect(screen.getByText('Can view')).toBeInTheDocument()

    const owners = screen.getByTestId('access-group-owner')
    expect(within(owners).getByText(/Matthias Bigl/)).toBeInTheDocument()
    expect(within(owners).queryByText(/Anna Weber/)).not.toBeInTheDocument()
  })

  test('omits groups nobody is in, rather than showing an empty heading', () => {
    render(
      <AccessOverview
        state={state({ entries: [entry('u-me', 'Me', 'owner', 'creator')] })}
      />,
    )

    expect(screen.getByTestId('access-group-owner')).toBeInTheDocument()
    expect(screen.queryByTestId('access-group-viewer')).not.toBeInTheDocument()
    expect(screen.queryByText('Can view')).not.toBeInTheDocument()
  })

  test('every row says WHY that person has access', () => {
    render(<AccessOverview state={state()} currentUserId="u-matthias" />)

    expect(screen.getByText('Created this')).toBeInTheDocument()
    expect(screen.getByText('Invited by Matthias Bigl')).toBeInTheDocument()
  })

  test('an unresolvable granter falls back to the anonymous reason, never a raw id', () => {
    render(<AccessOverview state={state()} />)

    expect(screen.getByText('Invited')).toBeInTheDocument()
    expect(screen.queryByText(/u-unknown/)).not.toBeInTheDocument()
  })

  test('project-derived access explains itself as membership', () => {
    render(
      <AccessOverview
        state={state({
          visibility: 'project',
          entries: [
            entry('u-matthias', 'Matthias Bigl', 'owner', 'creator'),
            entry('u-klaus', 'Klaus Berger', 'collaborator', 'visibility-project'),
          ],
        })}
      />,
    )

    const block = screen.getByTestId('access-derived')
    expect(within(block).getByText('Project member', { exact: false })).toBeInTheDocument()
    expect(within(block).getByText('Klaus Berger', { exact: false })).toBeInTheDocument()
    expect(screen.getAllByTestId('access-row')).toHaveLength(1)
    expect(block).toHaveClass('border')
    expect(block).not.toHaveClass('bg-muted')
  })

  test('a long derived list is bounded and counts the remainder', () => {
    render(
      <AccessOverview
        state={state({
          visibility: 'project',
          entries: [
            entry('u-matthias', 'Matthias Bigl', 'owner', 'creator'),
            ...Array.from({ length: 8 }, (_, index) =>
              entry(`u-${index}`, `Person ${index}`, 'collaborator', 'visibility-project'),
            ),
          ],
        })}
      />,
    )

    expect(
      within(screen.getByTestId('access-derived')).getByText(/and 3 more/),
    ).toBeInTheDocument()
  })

  test('sorts owners first and alphabetically inside a group', () => {
    render(
      <AccessOverview
        state={state({
          entries: [
            entry('u-zoe', 'Zoe Vogel', 'collaborator', 'grant', 'u-matthias'),
            entry('u-anna', 'Anna Weber', 'collaborator', 'grant', 'u-matthias'),
            entry('u-matthias', 'Matthias Bigl', 'owner', 'creator'),
          ],
        })}
      />,
    )

    const names = screen
      .getAllByTestId('access-row')
      .map((row) => row.querySelector('p')?.textContent?.trim())
    expect(names).toEqual(['Matthias Bigl', 'Anna Weber', 'Zoe Vogel'])
  })

  test('an empty roster still explains the rule instead of showing a bare blank', () => {
    render(<AccessOverview state={state({ entries: [], visibility: 'project' })} />)

    expect(screen.queryByTestId('access-row')).not.toBeInTheDocument()
    expect(screen.getByText('Who has access')).toBeInTheDocument()
    expect(
      screen.getAllByText('Everyone in this project can also read and contribute.').length,
    ).toBeGreaterThan(0)
  })
})

describe('AccessOverview — someone who can no longer read what the chat drew on (ADR-0088)', () => {
  test('says so on that person’s row, and on nobody else’s', () => {
    const lost = state().entries.map((candidate) =>
      candidate.person.userId === 'u-anna' ? { ...candidate, lostAccess: true } : { ...candidate, lostAccess: false },
    )
    render(<AccessOverview state={state({ entries: lost })} currentUserId="u-matthias" />)

    const rows = screen.getAllByTestId('access-row')
    const anna = rows.find((row) => row.textContent?.includes('Anna Weber')) as HTMLElement
    expect(within(anna).getByTestId('access-lost')).toHaveTextContent('No longer has access')
    expect(screen.getAllByTestId('access-lost')).toHaveLength(1)
    expect(anna).toHaveTextContent('Invited by Matthias Bigl')
  })
})
