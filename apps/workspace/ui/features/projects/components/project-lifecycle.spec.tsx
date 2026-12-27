import { render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { ProjectLifecycleView } from '@/lib/projects/project-status'
import { CurrentProjectProvider, type CurrentProject } from '../lib/current-project'
import { ProjectStatusBanner } from './project-status-banner'
import { ProjectLifecycleGroup } from './project-lifecycle-group'
import { PRODUCT_NAME } from '@/lib/brand'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }) }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const ACTIVE: ProjectLifecycleView = {
  status: 'active',
  pausedAt: null,
  closedAt: null,
  closedOutcome: null,
  endedOn: null,
  startedOn: '2023-04',
  suggestedEndedOn: null,
  suggestedOutcome: null,
}
const CLOSED: ProjectLifecycleView = {
  ...ACTIVE,
  status: 'closed',
  closedAt: '2026-10-06T10:00:00Z',
  closedOutcome: 'completed',
  endedOn: '2026-09',
}
const PAUSED: ProjectLifecycleView = { ...ACTIVE, status: 'paused', pausedAt: '2026-08-14T10:00:00Z' }

const project = (overrides: Partial<CurrentProject> = {}): CurrentProject => ({
  id: 'p1',
  name: 'Seestadt D12',
  status: 'closed',
  closedAt: '2026-10-06T10:00:00Z',
  readsBecauseClosed: false,
  lifecycle: CLOSED,
  canChangeStatus: false,
  ...overrides,
})

const statusPuts = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls
    .filter(([url, init]) => url === '/api/projects/p1/status' && (init as RequestInit | undefined)?.method === 'PUT')
    .map(([, init]) => JSON.parse(String((init as RequestInit).body)))

describe('ProjectStatusBanner', () => {
  afterEach(() => vi.unstubAllGlobals())

  test('says the project is closed, since when, and that it is read-only', () => {
    render(
      <CurrentProjectProvider value={project()}>
        <ProjectStatusBanner />
      </CurrentProjectProvider>
    )
    expect(screen.getByText('Closed project · read-only')).toBeInTheDocument()
    expect(screen.getByTestId('closed-project-banner')).toHaveTextContent(`Completed September 2026. Closed in ${PRODUCT_NAME} on October 6, 2026.`)
    expect(screen.getByTestId('closed-project-banner')).toHaveAttribute('role', 'status')
    expect(screen.getByTestId('closed-project-banner')).not.toHaveTextContent('closed projects are readable by the whole office')
    expect(screen.getByTestId('closed-project-banner')).not.toHaveTextContent('not realized')
    expect(screen.queryByRole('button', { name: 'Reopen project' })).not.toBeInTheDocument()
  })

  test('says a project was not realized', () => {
    render(
      <CurrentProjectProvider value={project({ lifecycle: { ...CLOSED, closedOutcome: 'cancelled' } })}>
        <ProjectStatusBanner />
      </CurrentProjectProvider>
    )
    expect(screen.getByTestId('closed-project-banner')).toHaveTextContent('It was not realized.')
  })

  test('tells someone who reads it only because it is closed why, and that restricted folders stay hidden', () => {
    render(
      <CurrentProjectProvider value={project({ readsBecauseClosed: true })}>
        <ProjectStatusBanner />
      </CurrentProjectProvider>
    )
    expect(screen.getByTestId('closed-project-banner')).toHaveTextContent('Folders with their own access list stay hidden from you.')
  })

  test('offers whoever may move it the way out: reopening asks first', async () => {
    const fetchMock = vi.fn(async () => Response.json({}))
    vi.stubGlobal('fetch', fetchMock)
    render(
      <CurrentProjectProvider value={project({ canChangeStatus: true })}>
        <ProjectStatusBanner />
      </CurrentProjectProvider>
    )
    await userEvent.click(screen.getByRole('button', { name: 'Reopen project' }))
    expect(statusPuts(fetchMock)).toEqual([])
    await userEvent.click(screen.getByRole('button', { name: 'Reopen' }))
    expect(statusPuts(fetchMock)).toEqual([{ status: 'active' }])
  })

  test('a paused project: since when, still editable, and resumed in one click', async () => {
    const fetchMock = vi.fn(async () => Response.json({}))
    vi.stubGlobal('fetch', fetchMock)
    render(
      <CurrentProjectProvider value={project({ status: 'paused', closedAt: null, lifecycle: PAUSED, canChangeStatus: true })}>
        <ProjectStatusBanner />
      </CurrentProjectProvider>
    )
    const banner = screen.getByTestId('paused-project-banner')
    expect(banner).toHaveTextContent('Paused since August 14, 2026.')
    expect(banner).toHaveTextContent('Everything stays editable.')
    await userEvent.click(within(banner).getByRole('button', { name: 'Resume' }))
    expect(statusPuts(fetchMock)).toEqual([{ status: 'active' }])
    expect(refresh).toHaveBeenCalled()
  })
})

describe('ProjectLifecycleGroup', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    refresh.mockClear()
  })

  test('says where the project stands in one word', () => {
    render(<ProjectLifecycleGroup projectId="p1" projectName="Alpine Tower" lifecycle={ACTIVE} />)
    expect(screen.getByTestId('project-lifecycle-status')).toHaveTextContent('Project statusActive')
  })

  test('deleting asks for the name first', async () => {
    const fetchMock = vi.fn(async () => Response.json({}))
    vi.stubGlobal('fetch', fetchMock)
    render(<ProjectLifecycleGroup projectId="p1" projectName="Alpine Tower" lifecycle={ACTIVE} />)
    await userEvent.click(screen.getByRole('button', { name: 'Delete project' }))
    expect(await screen.findByRole('dialog')).toHaveTextContent('Alpine Tower')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('pauses an active project without asking, and offers no pause once paused', async () => {
    const fetchMock = vi.fn(async () => Response.json({}))
    vi.stubGlobal('fetch', fetchMock)
    const { rerender } = render(<ProjectLifecycleGroup projectId="p1" projectName="Alpine Tower" lifecycle={ACTIVE} />)

    await userEvent.click(screen.getByRole('button', { name: /^Pause/ }))
    expect(statusPuts(fetchMock)).toEqual([{ status: 'paused' }])
    expect(refresh).toHaveBeenCalled()

    rerender(<ProjectLifecycleGroup projectId="p1" projectName="Alpine Tower" lifecycle={PAUSED} />)
    expect(screen.getByTestId('project-lifecycle-status')).toHaveTextContent('Paused')
    expect(screen.queryByRole('button', { name: /^Pause/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Close project/ })).toBeInTheDocument()
  })

  test('closing asks how it ended and when, then what stays, then the clear-out, and only then closes', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/cleanup')) return Response.json({ items: [], considered: 3, aiUsed: true, aiError: null })
      if (url.includes('/memory')) return Response.json({ items: [] })
      return Response.json({ status: 'closed' })
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<ProjectLifecycleGroup projectId="p1" projectName="Alpine Tower" lifecycle={{ ...ACTIVE, suggestedEndedOn: '2025-06' }} />)

    await userEvent.click(screen.getByRole('button', { name: /^Close project/ }))
    expect(await screen.findByTestId('close-step-ending')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Completion' })).toHaveTextContent('June')
    expect(screen.getByRole('combobox', { name: 'Year' })).toHaveTextContent('2025')
    await userEvent.click(screen.getByRole('radio', { name: /Not realized/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByTestId('closing-debrief')).toBeInTheDocument()
    expect(screen.getByTestId('close-step-keep')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByTestId('close-step-keep')).not.toBeVisible()
    expect(screen.getByTestId('closing-debrief')).toBeInTheDocument()
    expect(await screen.findByText(`${PRODUCT_NAME} proposes nothing to remove.`)).toBeInTheDocument()
    expect(statusPuts(fetchMock)).toEqual([])
    await userEvent.click(screen.getByRole('button', { name: 'Close project' }))

    expect(statusPuts(fetchMock)).toEqual([{ status: 'closed', outcome: 'cancelled', endedOn: '2025-06' }])
    expect(refresh).toHaveBeenCalled()
  })

  test('a project whose start lies ahead closes in the start\'s month, and offers nothing earlier', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ items: [], considered: 0, aiUsed: false, aiError: null })))
    render(<ProjectLifecycleGroup projectId="p1" projectName="Alpine Tower" lifecycle={{ ...ACTIVE, startedOn: '2099-01' }} />)

    await userEvent.click(screen.getByRole('button', { name: /^Close project/ }))
    expect(await screen.findByRole('combobox', { name: 'Completion' })).toHaveTextContent('January')
    await userEvent.click(screen.getByRole('combobox', { name: 'Year' }))
    expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual(['2099'])
    await userEvent.keyboard('{Escape}')
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
    await userEvent.click(screen.getByRole('radio', { name: /Not realized/ }))
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled()
  })

  test('a closed project says how it ended, and leaves the date and the way back to the banner over the page', () => {
    render(<ProjectLifecycleGroup projectId="p1" projectName="Alpine Tower" lifecycle={CLOSED} />)

    expect(screen.getByTestId('project-lifecycle-status')).toHaveTextContent('ClosedCompleted')
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Delete project'])
  })
})
