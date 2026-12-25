import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import type { ProjectOverviewData } from '../../types'
import type { ProjectUsage } from '@/lib/budgets/project-usage'
import { memoryGlanceOf } from '../../lib/memory-glance'
import { ProjectOverview } from './project-overview'
import { PRODUCT_NAME } from '@/lib/brand'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }))
vi.mock('../project-lifecycle-card', () => ({
  ProjectLifecycleCard: (props: { lifecycle: { status: string } }) => (
    <div data-testid="project-lifecycle-card" data-status={props.lifecycle.status} />
  ),
}))
vi.mock('../project-record', () => ({
  ProjectRecord: () => <div data-testid="project-record" />,
}))

const ACTIVE: ProjectOverviewData['lifecycle'] = {
  status: 'active',
  pausedAt: null,
  closedAt: null,
  closedOutcome: null,
  endedOn: null,
  startedOn: null,
  suggestedEndedOn: null,
  suggestedOutcome: null,
}

const DATA: ProjectOverviewData = {
  id: 'p1',
  name: 'Alpine Tower',
  collectionName: 'proj_1',
  status: 'active',
  lifecycle: ACTIVE,
  createdAt: '2026-07-01T10:00:00Z',
  profileDisplay: { summary: 'Wohnbau GK4 in Wien.' },
  profile: null,
  documentCount: 12,
  totalFileSize: 48_000_000,
  recentDocuments: [
    {
      id: 'd1',
      filename: 'Einreichplan.pdf',
      fileSize: 100,
      contentType: 'application/pdf',
      status: 'completed',
      createdAt: new Date('2026-10-01T10:00:00Z'),
    },
  ],
}

const USAGE: ProjectUsage = {
  unit: 'credit',
  day: { amount: 4, events: 2 },
  month: { amount: 120, events: 40 },
  perModel: [],
  projectLimit: null,
  orgLimit: { unit: 'credit', dailyLimit: null, monthlyLimit: 1000 },
  blockedScope: null,
}

const ACTIVITY = {
  questionsThisMonth: 84,
  peopleThisMonth: 5,
  daily: [{ day: '2026-10-08', questions: 6 }],
}

const MEMORY = memoryGlanceOf([
  { id: 'm2', content: 'Tiefgarage geplant', pinned: false, verification: 'unverified' },
  { id: 'm1', content: 'Sichtbeton Nordfassade', pinned: true, verification: 'user_confirmed' },
  { id: 'm3', content: 'Dachterrasse gestrichen', pinned: false, verification: 'user_confirmed' },
])

const VIEWER = {
  manage: false,
  changeStatus: false,
  writeMemory: false,
  editProfile: false,
  manageMembers: false,
}
const ADMIN = {
  manage: true,
  changeStatus: true,
  writeMemory: true,
  editProfile: true,
  manageMembers: true,
}

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    if (url.includes('/members')) {
      return Response.json({
        members: [
          { userId: 'u1', name: 'Anna Berger', email: null, profilePictureUrl: null, role: 'project-admin' },
          { userId: 'u2', name: 'Markus Klein', email: null, profilePictureUrl: null, role: null },
        ],
      })
    }
    return Response.json({})
  })
})

afterEach(() => vi.restoreAllMocks())

describe('ProjectOverview', () => {
  test('a viewer gets no project menu, no briefing editor, no spend and no roster', () => {
    render(<ProjectOverview data={DATA} activity={ACTIVITY} memory={MEMORY} usage={null} access={VIEWER} />)

    expect(screen.queryByRole('button', { name: 'Project actions' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Edit briefing/ })).not.toBeInTheDocument()
    expect(screen.queryByTestId('overview-usage')).not.toBeInTheDocument()
    expect(screen.queryByTestId('overview-members')).not.toBeInTheDocument()
  })

  test('a page among the newest documents goes by its title', () => {
    const page = { ...DATA.recentDocuments[0], id: 'd2', filename: 'Bemusterung.md', displayName: 'Bemusterung Fassade.md', contentType: 'text/markdown' }
    render(<ProjectOverview data={{ ...DATA, recentDocuments: [page] }} activity={ACTIVITY} memory={MEMORY} usage={null} access={VIEWER} />)
    expect(screen.getByText('Bemusterung Fassade')).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent('.md')
  })

  test('an open setup is ONE way in, saying what waits, and the briefing waits until it is done', () => {
    const { rerender } = render(
      <ProjectOverview
        data={DATA}
        activity={ACTIVITY}
        memory={MEMORY}
        usage={null}
        access={ADMIN}
        setupProgress={{ status: 'ready', counts: { documentsRead: 23, suggested: 41, contradictions: 1, decisiveOpen: 2 }, openQuestions: 3 }}
      />
    )

    const hero = screen.getByTestId('overview-hero')
    const setup = within(hero).getByRole('link', { name: /Continue setup/ })
    expect(setup).toHaveAttribute('href', '/app/projects/p1/setup')
    expect(setup).toHaveTextContent('3 questions open')
    expect(within(hero).queryByRole('link', { name: /briefing/i })).not.toBeInTheDocument()

    rerender(
      <ProjectOverview
        data={DATA}
        activity={ACTIVITY}
        memory={MEMORY}
        usage={null}
        access={ADMIN}
        setupProgress={{ status: 'reading', counts: null, openQuestions: 0 }}
      />
    )
    expect(within(hero).getByRole('link', { name: /Continue setup/ })).toHaveTextContent(`${PRODUCT_NAME} is still evaluating`)

    rerender(<ProjectOverview data={DATA} activity={ACTIVITY} memory={MEMORY} usage={null} access={ADMIN} />)
    expect(within(hero).queryByRole('link', { name: /Continue setup/ })).not.toBeInTheDocument()
    expect(within(hero).getByRole('link', { name: /briefing/i })).toHaveAttribute('href', '/app/projects/p1/intake')
  })

  test('a finished setup is not open again, but its open questions stay one click away', () => {
    render(
      <ProjectOverview data={DATA} activity={ACTIVITY} memory={MEMORY} usage={null} access={ADMIN} setupProgress={{ status: 'completed', counts: null, openQuestions: 3 }} />
    )
    const hero = screen.getByTestId('overview-hero')
    expect(within(hero).queryByRole('link', { name: /Continue setup/ })).not.toBeInTheDocument()
    expect(within(hero).getByRole('link', { name: '3 questions open' })).toHaveAttribute('href', '/app/projects/p1/setup?step=questions')
  })

  test('the project details stay one click away on any day', () => {
    render(
      <ProjectOverview data={DATA} activity={ACTIVITY} memory={MEMORY} usage={null} access={ADMIN} setupProgress={{ status: 'completed', counts: null, openQuestions: 3, profileStays: true }} />
    )
    const hero = screen.getByTestId('overview-hero')
    expect(within(hero).getByRole('link', { name: 'Project details' })).toHaveAttribute('href', '/app/projects/p1/setup?step=profile')
    expect(within(hero).queryByRole('link', { name: '3 questions open' })).not.toBeInTheDocument()
  })

  test('an open setup without counts says nothing it does not know', () => {
    render(<ProjectOverview data={DATA} activity={ACTIVITY} memory={MEMORY} usage={null} access={ADMIN} setupOpen />)
    expect(within(screen.getByTestId('overview-hero')).getByRole('link', { name: /Continue setup/ })).toBeInTheDocument()
    expect(screen.queryByTestId('overview-setup-note')).not.toBeInTheDocument()
  })

  test('an admin gets the menu, the spend and the roster', async () => {
    render(<ProjectOverview data={DATA} activity={ACTIVITY} memory={MEMORY} usage={USAGE} access={ADMIN} />)

    expect(screen.getByRole('button', { name: 'Project actions' })).toBeInTheDocument()
    expect(screen.getByTestId('overview-usage')).toHaveTextContent('120 credits')
    const members = screen.getByTestId('overview-members')
    expect(await within(members).findByText('person')).toBeInTheDocument()
  })

  test('the memory tile stands with the page: how many notes, what is left to review, the pinned one first', () => {
    render(<ProjectOverview data={DATA} activity={ACTIVITY} memory={MEMORY} usage={null} access={VIEWER} />)

    const memory = screen.getByTestId('overview-memory')
    expect(within(memory).getByText('3')).toBeInTheDocument()
    expect(within(memory).getByText('1 to review')).toBeInTheDocument()
    expect(within(memory).getAllByRole('listitem').map((note) => note.textContent)).toEqual(['Sichtbeton Nordfassade', 'Tiefgarage geplant'])
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  test('the memory tile says so where the notes could not be read', () => {
    render(<ProjectOverview data={DATA} activity={ACTIVITY} memory={null} usage={null} access={VIEWER} />)
    expect(screen.getByTestId('overview-memory')).toHaveTextContent('Memory could not be loaded.')
  })

  test.each([
    ['nobody is on it', () => Response.json({ members: [] }), 'Nobody is assigned to this project yet.'],
    ['the roster cannot be read', () => new Response(null, { status: 500 }), 'The roster could not be loaded.'],
    ['somebody is on it', () => Response.json({ members: [{ userId: 'u1', name: 'Anna Berger', email: null, profilePictureUrl: null, role: 'project-admin' }] }), 'person'],
  ])('the members tile keeps the room it waited in when %s', async (_case, answer, said) => {
    vi.mocked(globalThis.fetch).mockImplementation(async () => answer())
    render(<ProjectOverview data={DATA} activity={ACTIVITY} memory={MEMORY} usage={USAGE} access={ADMIN} />)

    const body = screen.getByTestId('overview-members-body')
    expect(body).toHaveClass('min-h-26')
    await waitFor(() => expect(body).toHaveTextContent(said))
    expect(screen.getByTestId('overview-members-body')).toBe(body)
    expect(body).toHaveClass('min-h-26')
  })

  test('everyone sees the activity counts, never the spend', () => {
    render(<ProjectOverview data={DATA} activity={ACTIVITY} memory={MEMORY} usage={null} access={VIEWER} />)

    const activity = screen.getByTestId('overview-activity')
    expect(within(activity).getByText('84')).toBeInTheDocument()
    expect(within(activity).getByText('5')).toBeInTheDocument()
    expect(screen.queryByText(/credits/)).not.toBeInTheDocument()
  })

  test('a closed project (ADR-0090): no rename, but the status control, reopening and deletion stay with the manager', async () => {
    const user = userEvent.setup()
    render(
      <ProjectOverview
        data={{
          ...DATA,
          status: 'closed',
          lifecycle: { ...ACTIVE, status: 'closed', closedAt: '2026-10-06T10:00:00Z', closedOutcome: 'completed', endedOn: '2026-09' },
        }}
        activity={ACTIVITY}
        memory={MEMORY}
        usage={null}
        access={{ ...ADMIN, manage: false, writeMemory: false }}
      />
    )

    expect(within(screen.getByTestId('overview-hero')).getByText('Closed')).toBeInTheDocument()
    expect(screen.getByTestId('project-lifecycle-card')).toHaveAttribute('data-status', 'closed')
    await user.click(screen.getByRole('button', { name: 'Project actions' }))
    expect(await screen.findByRole('menuitem', { name: 'Delete project' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Reopen project' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Pause' })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Rename' })).not.toBeInTheDocument()
  })

  test('an active project offers pausing and closing from the hero menu, and carries no status chip (ADR-0098)', async () => {
    const user = userEvent.setup()
    render(<ProjectOverview data={DATA} activity={ACTIVITY} memory={MEMORY} usage={null} access={ADMIN} />)

    expect(within(screen.getByTestId('overview-hero')).queryByText('Active')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Project actions' }))
    expect(await screen.findByRole('menuitem', { name: 'Pause' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Close project' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Resume' })).not.toBeInTheDocument()
  })

  test('a paused project says so in the hero and offers resuming', async () => {
    const user = userEvent.setup()
    render(
      <ProjectOverview
        data={{ ...DATA, status: 'paused', lifecycle: { ...ACTIVE, status: 'paused', pausedAt: '2026-09-01T10:00:00Z' } }}
        activity={ACTIVITY}
        memory={MEMORY}
        usage={null}
        access={ADMIN}
      />
    )

    expect(within(screen.getByTestId('overview-hero')).getByText('Paused')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Project actions' }))
    expect(await screen.findByRole('menuitem', { name: 'Resume' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Close project' })).toBeInTheDocument()
  })

  test('viewers see no status control, but the project record and similar projects', () => {
    render(
      <ProjectOverview
        data={DATA}
        activity={ACTIVITY}
        memory={MEMORY}
        usage={null}
        access={VIEWER}
        projectRecord={{
          address: null,
          startedOn: null,
          startedOnIsDefault: false,
          endedOn: null,
          people: [],
          rosterKnown: true,
          canEdit: false,
          canErase: false,
        }}
        similar={<div data-testid="similar-slot" />}
      />
    )

    expect(screen.queryByTestId('project-lifecycle-card')).not.toBeInTheDocument()
    expect(screen.getByTestId('project-record')).toBeInTheDocument()
    expect(screen.getByTestId('similar-slot')).toBeInTheDocument()
  })
})
