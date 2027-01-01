import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import type { ProjectOverviewData } from '../../types'
import type { ProjectUsage } from '@/lib/budgets/project-usage'
import { memoryGlanceOf } from '../../lib/memory-glance'
import { SIMILAR_PAGE, SIMILAR_PROJECTS } from '@/app/dev/_fixtures/similar-projects'
import type { SimilarProjectsPage } from '@/lib/references/types'
import { ProjectOverview } from './project-overview'
import { SimilarProjectsRow } from './section-rows'
import { PRODUCT_NAME } from '@/lib/brand'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }))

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
          { userId: 'u3', name: 'Lena Hofer', email: null, profilePictureUrl: null, role: null, officeAccess: true },
        ],
      })
    }
    return Response.json({})
  })
})

afterEach(() => vi.restoreAllMocks())

describe('ProjectOverview', () => {
  test('a viewer reads the project and its contents, and gets nothing to change, no spend and no roster', () => {
    render(<ProjectOverview data={DATA} activity={ACTIVITY} memory={MEMORY} usage={null} access={VIEWER} />)

    const about = screen.getByTestId('overview-about')
    expect(about).toHaveTextContent('Alpine Tower')
    expect(about).toHaveTextContent('Wohnbau GK4 in Wien.')
    expect(within(about).queryByRole('link')).not.toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByTestId('overview-usage')).not.toBeInTheDocument()
    expect(screen.queryByTestId('overview-members')).not.toBeInTheDocument()
    expect(screen.queryByTestId('project-lifecycle')).not.toBeInTheDocument()
    expect(screen.getByTestId('overview-activity')).toHaveTextContent('84 questions · 5 people')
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

    const setup = screen.getByRole('link', { name: /Continue setup/ })
    expect(setup).toHaveAttribute('href', '/app/projects/p1/setup')
    expect(setup).toHaveTextContent('3 questions open')
    expect(screen.queryByRole('link', { name: /Project profile/ })).not.toBeInTheDocument()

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
    expect(screen.getByRole('link', { name: /Continue setup/ })).toHaveTextContent(`${PRODUCT_NAME} is still evaluating`)

    rerender(<ProjectOverview data={DATA} activity={ACTIVITY} memory={MEMORY} usage={null} access={ADMIN} />)
    expect(screen.queryByRole('link', { name: /Continue setup/ })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Project profile/ })).toHaveAttribute('href', '/app/projects/p1/intake')
  })

  test('an open setup without counts says nothing it does not know', () => {
    render(<ProjectOverview data={DATA} activity={ACTIVITY} memory={MEMORY} usage={null} access={ADMIN} setupOpen />)
    expect(screen.getByTestId('overview-setup')).toHaveTextContent(/^Continue setup$/)
  })

  test('a finished setup is not open again, but its open questions stay one click away', () => {
    render(
      <ProjectOverview data={DATA} activity={ACTIVITY} memory={MEMORY} usage={null} access={ADMIN} setupProgress={{ status: 'completed', counts: null, openQuestions: 3 }} />
    )
    expect(screen.queryByRole('link', { name: /Continue setup/ })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: '3 questions open' })).toHaveAttribute('href', '/app/projects/p1/setup?step=questions')
  })

  test('the project details stay one click away on any day', () => {
    render(
      <ProjectOverview data={DATA} activity={ACTIVITY} memory={MEMORY} usage={null} access={ADMIN} setupProgress={{ status: 'completed', counts: null, openQuestions: 3, profileStays: true }} />
    )
    expect(screen.getByRole('link', { name: 'Project details' })).toHaveAttribute('href', '/app/projects/p1/setup?step=profile')
    expect(screen.queryByRole('link', { name: '3 questions open' })).not.toBeInTheDocument()
  })

  test('a manager sees who is on it and what it used, against the limit', async () => {
    render(<ProjectOverview data={DATA} activity={ACTIVITY} memory={MEMORY} usage={USAGE} access={ADMIN} />)

    expect(screen.getByTestId('overview-usage')).toHaveTextContent('120 of 1,000 credits')
    expect(screen.queryByTestId('overview-activity')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('overview-members')).toHaveTextContent('Anna Berger, Lena Hofer'))
    expect(screen.getByTestId('overview-members')).not.toHaveTextContent('Markus Klein')
  })

  test('says a limit is reached, and no figure that may belong to another limit', () => {
    render(<ProjectOverview data={DATA} activity={ACTIVITY} memory={MEMORY} usage={{ ...USAGE, blockedScope: 'project' }} access={ADMIN} />)
    expect(screen.getByTestId('overview-usage')).toHaveTextContent(/^Usage & budgetLimit reached$/)
  })

  test.each([
    ['nobody is on it', () => Response.json({ members: [] }), 'Nobody assigned'],
    ['the roster cannot be read', () => new Response(null, { status: 500 }), 'Not loaded'],
  ])('the members line says so when %s', async (_case, answer, said) => {
    vi.mocked(globalThis.fetch).mockImplementation(async () => answer())
    render(<ProjectOverview data={DATA} activity={ACTIVITY} memory={MEMORY} usage={USAGE} access={ADMIN} />)
    await waitFor(() => expect(screen.getByTestId('overview-members')).toHaveTextContent(said))
  })

  test('the memory line stands with the page: how many notes and what is left to review', () => {
    const { rerender } = render(<ProjectOverview data={DATA} activity={ACTIVITY} memory={MEMORY} usage={null} access={VIEWER} />)
    expect(screen.getByRole('link', { name: 'Project memory 3 notes · 1 to review' })).toHaveAttribute('href', '/app/projects/p1/settings/memory')
    expect(globalThis.fetch).not.toHaveBeenCalled()

    rerender(<ProjectOverview data={DATA} activity={ACTIVITY} memory={null} usage={null} access={VIEWER} />)
    expect(screen.getByTestId('overview-memory')).toHaveTextContent('Not loaded')
  })

  test('the name is where a project is renamed', async () => {
    const user = userEvent.setup()
    render(<ProjectOverview data={DATA} activity={ACTIVITY} memory={MEMORY} usage={null} access={ADMIN} />)
    await user.click(screen.getByRole('button', { name: 'Name Alpine Tower' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  test('a closed project (ADR-0090): no rename, but deletion stays with the manager', () => {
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

    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Delete project'])
    expect(screen.queryByRole('button', { name: /^Name/ })).not.toBeInTheDocument()
  })
})

describe('SimilarProjectsRow', () => {
  const value = (page: SimilarProjectsPage | null) => {
    const { unmount } = render(<SimilarProjectsRow page={page} href="/references" />)
    const said = screen.getByRole('link').textContent
    unmount()
    return said
  }

  test('counts only the projects that share something, and claims no total it was not given', () => {
    const alike = { ...SIMILAR_PAGE, projects: Array.from({ length: 5 }, (_, i) => ({ ...SIMILAR_PROJECTS[0], id: `p-${i}` })), more: 0 }
    expect(value(alike)).toBe('Similar projects5')
    expect(value({ ...alike, more: 4 })).toBe('Similar projects5+')
    expect(value(SIMILAR_PAGE)).toBe('Similar projects2')
    expect(value({ ...SIMILAR_PAGE, projects: SIMILAR_PROJECTS.filter((project) => !project.alike) })).toBe('Similar projectsNone')
    expect(value(null)).toBe('Similar projects')
  })
})
