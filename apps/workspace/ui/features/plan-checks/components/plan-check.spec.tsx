import { describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen, waitFor, within } from '@testing-library/react'
import { I18nProvider } from '@/i18n'
import { setFindingAside, undoFindingSetAside, updateAnnotation } from '@/lib/annotations/client'
import { PlanCheckRequestError, type PlanCheckClient } from '@/lib/plan-checks/client'
import type { PlanCheckView } from '@/lib/plan-checks/wire'
import { FIXTURE_CHECK, FIXTURE_DOCUMENT, FIXTURE_PROJECT, finishedPlanCheckFixture, planCheckFixture } from '../fixtures'
import { PlanCheckCard } from './plan-check-card'
import { PlanCheckDialog } from './plan-check-dialog'
import { PlanCheckPage } from './plan-check-page'
import { PlanCheckPlan } from './plan-check-plan'

const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn() }), usePathname: () => '/app' }))
vi.mock('@/hooks/use-is-mobile', () => ({ useIsMobile: () => false }))
vi.mock('@/features/knowledge', () => ({ PageRegionThumbnail: () => null }))
vi.mock('@/lib/annotations/client', () => ({
  updateAnnotation: vi.fn(async () => ({})),
  setFindingAside: vi.fn(async () => ({})),
  undoFindingSetAside: vi.fn(async () => ({})),
}))

function client(over: Partial<PlanCheckClient> = {}): PlanCheckClient {
  return {
    list: vi.fn(),
    get: vi.fn(async () => planCheckFixture()),
    create: vi.fn(async () => planCheckFixture()),
    update: vi.fn(async () => planCheckFixture()),
    start: vi.fn(async () => planCheckFixture({ status: 'running', startedAt: '2026-12-02T09:01:00.000Z' })),
    cancel: vi.fn(async () => planCheckFixture({ status: 'cancelled' })),
    ...over,
  }
}

const inEnglish = (node: React.ReactNode) =>
  render(
    <I18nProvider initialLocale="en" fixedLocale>
      {node}
    </I18nProvider>
  )

describe('the dialog', () => {
  const files = [
    { documentId: 'd1', name: 'Ground floor.pdf', versionNumber: 3 },
    { documentId: 'd2', name: 'Room schedule.xlsx', versionNumber: null },
  ]

  it('draws up a plan from the files, the focus and the purpose, and shows it before anything starts', async () => {
    const user = userEvent.setup()
    const api = client()
    inEnglish(<PlanCheckDialog open onOpenChange={() => {}} projectId={FIXTURE_PROJECT} files={files} client={api} />)

    expect(screen.getByText('Revision 3')).toBeInTheDocument()
    await user.click(within(screen.getAllByTestId('plan-check-role')[1]).getByRole('radio', { name: 'Reference' }))
    await user.click(screen.getByTestId('plan-check-focus-areas'))
    await user.type(screen.getByTestId('plan-check-purpose'), 'Permit submission')
    await user.click(screen.getByRole('button', { name: 'See check plan' }))

    expect(api.create).toHaveBeenCalledWith(FIXTURE_PROJECT, {
      title: 'Plan check: Ground floor · Room schedule',
      purpose: 'Permit submission',
      focus: ['areas'],
      documents: [
        { documentId: 'd1', role: 'subject' },
        { documentId: 'd2', role: 'reference' },
      ],
      points: ['Room areas against the room list', 'Usable areas per unit match'],
    })
    expect(await screen.findByTestId('plan-check-plan')).toBeInTheDocument()
    expect(api.start).not.toHaveBeenCalled()
  })

  it('starts the check on Start and goes to its page', async () => {
    const user = userEvent.setup()
    const api = client()
    inEnglish(<PlanCheckDialog open onOpenChange={() => {}} projectId={FIXTURE_PROJECT} files={files} client={api} />)
    await user.click(screen.getByRole('button', { name: 'See check plan' }))
    await user.click(await screen.findByRole('button', { name: 'Start check' }))
    expect(api.start).toHaveBeenCalledWith(FIXTURE_PROJECT, FIXTURE_CHECK)
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/app/projects/${FIXTURE_PROJECT}/checks/${FIXTURE_CHECK}`))
  })

  it('says a refusal in the reader’s words', async () => {
    const user = userEvent.setup()
    const api = client({ create: vi.fn(async () => Promise.reject(new PlanCheckRequestError(422, 'plan-check-no-version'))) })
    inEnglish(<PlanCheckDialog open onOpenChange={() => {}} projectId={FIXTURE_PROJECT} files={files} client={api} />)
    await user.click(screen.getByRole('button', { name: 'See check plan' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('A file has no revision to compare yet.')
  })
})

describe('the check plan', () => {
  const plan = (over = {}) => {
    const props = {
      check: planCheckFixture(),
      busy: null,
      errorKey: null,
      onStart: vi.fn(),
      onDiscard: vi.fn(),
      onSave: vi.fn(async () => true),
      ...over,
    }
    inEnglish(<PlanCheckPlan {...props} />)
    return props
  }

  it('shows what is compared, the focus, the points, what not and the effort', () => {
    plan()
    const files = screen.getByTestId('plan-check-files')
    expect(within(files).getByText('Ground floor.pdf')).toBeInTheDocument()
    expect(within(files).getByText(/Revision 3 · current revision · To check · all pages/)).toBeInTheDocument()
    expect(screen.getByText('Room areas against the room schedule')).toBeInTheDocument()
    expect(screen.getByText(/Outside the focus: Dimensions and levels/)).toBeInTheDocument()
    expect(screen.getByTestId('plan-check-effort')).toHaveTextContent('about 5–13 minutes')
    expect(screen.getByText(/Proposed by/)).toBeInTheDocument()
  })

  it('edits the points and saves them as a list', async () => {
    const user = userEvent.setup()
    const props = plan()
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    await user.click(screen.getByRole('button', { name: 'Remove point 2' }))
    await user.click(screen.getByRole('button', { name: 'Add a point' }))
    await user.type(screen.getByRole('textbox', { name: 'Point 2' }), 'Door widths')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(props.onSave).toHaveBeenCalledWith({
      focus: ['areas'],
      points: ['Room areas against the room schedule', 'Door widths'],
      purpose: 'Permit submission next week',
    })
  })

  it('asks before discarding, and cannot start without a point', async () => {
    const user = userEvent.setup()
    const props = plan({ check: planCheckFixture({ points: [], canStart: false }) })
    expect(screen.getByRole('button', { name: 'Start check' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Discard' }))
    expect(props.onDiscard).not.toHaveBeenCalled()
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Discard' }))
    expect(props.onDiscard).toHaveBeenCalled()
  })
})

describe('the check’s page', () => {
  it('sums up the result, groups the findings, opens each at its place and lists what could not be checked', async () => {
    const user = userEvent.setup()
    const openPlace = vi.fn()
    inEnglish(
      <PlanCheckPage
        projectId={FIXTURE_PROJECT}
        checkId={FIXTURE_CHECK}
        initial={finishedPlanCheckFixture()}
        client={client({ get: vi.fn(async () => finishedPlanCheckFixture()) })}
        openPlace={openPlace}
        placeOpen
      />
    )
    const result = screen.getByTestId('plan-check-result')
    expect(within(result).getByRole('heading', { level: 2 })).toHaveTextContent('2 findings need your decision')
    expect(screen.getByTestId('plan-check-tiles')).toHaveTextContent('Checked1 of 2To decide2Couldn’t check1')
    expect(result).toHaveTextContent('Confirm what is right and dismiss the rest with a reason.')
    expect(within(screen.getByTestId('plan-check-group-deviation')).getAllByTestId('plan-check-finding')).toHaveLength(2)
    expect(screen.getByTestId('plan-check-group-undecidable')).toHaveTextContent('To clarify')
    await user.click(screen.getByRole('button', { name: /Deviations, Ground floor.pdf, page 1: Room 0.12/ }))
    expect(openPlace).toHaveBeenCalledWith({
      documentId: finishedPlanCheckFixture().findingList[0].documentId,
      annotationId: finishedPlanCheckFixture().findingList[0].annotationId,
    })
    openPlace.mockClear()
    await user.click(screen.getByRole('button', { name: 'Show finding 5 on the plan, Ground floor.pdf page 1' }))
    expect(openPlace).toHaveBeenCalledWith({
      documentId: finishedPlanCheckFixture().findingList[1].documentId,
      annotationId: finishedPlanCheckFixture().findingList[1].annotationId,
    })
    expect(within(screen.getAllByTestId('plan-check-finding')[1]).getByTestId('plan-check-finding-state')).toHaveTextContent('Confirmed')
    const notChecked = screen.getByTestId('plan-check-not-checked')
    expect(notChecked).toHaveTextContent('Usable areas per unit match')
    expect(notChecked).toHaveTextContent('The room schedule states no usable areas per unit.')
    expect(notChecked).not.toHaveTextContent('To clarify')
    expect(screen.getByTestId('plan-check-cover-sheet')).toHaveAttribute('href', expect.stringContaining(`planCheckId=${FIXTURE_CHECK}`))
  })

  it('opens the first plan beside at desk width when none is open', () => {
    const openPlace = vi.fn()
    inEnglish(
      <PlanCheckPage
        projectId={FIXTURE_PROJECT}
        checkId={FIXTURE_CHECK}
        initial={finishedPlanCheckFixture()}
        client={client()}
        openPlace={openPlace}
      />
    )
    expect(openPlace).toHaveBeenCalledWith({ documentId: finishedPlanCheckFixture().documents[0].documentId })
  })

  it('says so when the check is gone', async () => {
    inEnglish(
      <PlanCheckPage
        projectId={FIXTURE_PROJECT}
        checkId={FIXTURE_CHECK}
        client={client({ get: vi.fn(async () => Promise.reject(new PlanCheckRequestError(404, null))) })}
        openPlace={vi.fn()}
      />
    )
    expect(await screen.findByText('This plan check does not exist, or you may not see it.')).toBeInTheDocument()
  })

  it('shows a load error with a retry', async () => {
    inEnglish(
      <PlanCheckPage
        projectId={FIXTURE_PROJECT}
        checkId={FIXTURE_CHECK}
        client={client({ get: vi.fn(async () => Promise.reject(new PlanCheckRequestError(500, null))) })}
        openPlace={vi.fn()}
      />
    )
    expect(await screen.findByText('The plan check could not be loaded.')).toBeInTheDocument()
  })
})

describe('setting a finding aside on the check’s page', () => {
  const page = (get = vi.fn(async () => finishedPlanCheckFixture())) =>
    inEnglish(
      <PlanCheckPage
        projectId={FIXTURE_PROJECT}
        checkId={FIXTURE_CHECK}
        initial={finishedPlanCheckFixture()}
        client={client({ get })}
        openPlace={vi.fn()}
        placeOpen
      />
    )

  it('sets a finding aside with one tap on a reason, the optional line going with it, and reads the check again', async () => {
    const user = userEvent.setup()
    const get = vi.fn(async () => finishedPlanCheckFixture())
    page(get)
    const [first] = within(screen.getByTestId('plan-check-group-deviation')).getAllByTestId('plan-check-finding')
    await user.click(within(first).getByRole('button', { name: 'Dismiss finding 4' }))
    const reasons = await screen.findByTestId('finding-set-aside-reasons')
    expect(within(reasons).getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Intended',
      'Agreed with the client',
      'Not relevant here',
    ])
    await user.type(within(reasons).getByLabelText('A line on it (optional)'), 'Planned this way')
    await user.click(within(reasons).getByRole('button', { name: 'Intended' }))
    expect(setFindingAside).toHaveBeenCalledWith(FIXTURE_DOCUMENT, '00000000-0000-4000-8000-000000000a01', {
      reason: 'intended',
      note: 'Planned this way',
    })
    await waitFor(() => expect(get).toHaveBeenCalled())
  })

  it('lists what was set aside apart, with its reason, and undoes it', async () => {
    const user = userEvent.setup()
    page()
    const aside = screen.getByTestId('plan-check-group-set-aside')
    expect(aside).toHaveTextContent('Room 0.21')
    expect(aside).toHaveTextContent('Dismissed · Agreed with the client · Built-in wardrobe, agreed on site 28.11.')
    expect(within(screen.getByTestId('plan-check-group-deviation')).queryByText(/Room 0.21/)).toBeNull()
    await user.click(within(aside).getByRole('button', { name: 'Undo dismissing finding 7' }))
    expect(undoFindingSetAside).toHaveBeenCalledWith(FIXTURE_DOCUMENT, '00000000-0000-4000-8000-000000000a04')
  })

  it('says so on the row when the undo did not work', async () => {
    const user = userEvent.setup()
    vi.mocked(undoFindingSetAside).mockRejectedValueOnce(new Error('409'))
    page()
    const aside = screen.getByTestId('plan-check-group-set-aside')
    await user.click(within(aside).getByRole('button', { name: 'Undo dismissing finding 7' }))
    expect(await within(aside).findByRole('alert')).toHaveTextContent('That did not work. Please try again.')
  })

  it('says quietly what it did not raise again, and shows them with their reasons on request', async () => {
    const user = userEvent.setup()
    page()
    const earlier = screen.getByTestId('not-raised-earlier')
    expect(earlier).toHaveTextContent('2 findings dismissed earlier were not raised again')
    await user.click(within(earlier).getByText('Show'))
    const items = within(earlier).getAllByTestId('not-raised-earlier-item')
    expect(items[0]).toHaveTextContent('Ground floor.pdf · Page 1 · Intended · Anna Weber')
    expect(items[1]).toHaveTextContent('Not relevant here · Shafts are not listed in the room schedule.')
  })
})

describe('the check while it runs and once it ended', () => {
  const runningCheck = () =>
    planCheckFixture({
      status: 'running',
      confirmedBy: 'user_anna',
      startedAt: '2026-12-02T09:01:00.000Z',
      progress: { done: 1, total: 2 },
      points: [
        { id: 'p1', position: 1, text: 'Room areas against the room schedule', outcome: 'checked', reason: null },
        { id: 'p2', position: 2, text: 'Usable areas per unit match', outcome: 'planned', reason: null },
      ],
    })
  const show = (check: PlanCheckView) =>
    inEnglish(
      <PlanCheckPage projectId={FIXTURE_PROJECT} checkId={FIXTURE_CHECK} initial={check} client={client({ get: vi.fn(async () => check) })} openPlace={vi.fn()} placeOpen />
    )

  it('shows each point as checked, being checked or waiting, and says findings come in as they are found', () => {
    show(runningCheck())
    expect(screen.getByTestId('plan-check-progress')).toHaveTextContent('Checking · 1 of 2')
    const states = within(screen.getByTestId('plan-check-running')).getAllByRole('listitem')
    expect(states.map((item) => item.getAttribute('data-state'))).toEqual(['checked', 'now'])
    expect(screen.getByTestId('plan-check-findings-empty')).toHaveTextContent('Findings appear here as they come in.')
    expect(screen.queryByTestId('plan-check-result')).toBeNull()
  })

  it('counts a point a cancelled check never reached as not checked, and says why', () => {
    show({ ...runningCheck(), status: 'cancelled', finishedAt: '2026-12-02T09:04:00.000Z' })
    expect(within(screen.getByTestId('plan-check-result')).getByRole('heading', { level: 2 })).toHaveTextContent('Check cancelled')
    expect(screen.getByTestId('plan-check-tiles')).toHaveTextContent('Couldn’t check1')
    expect(screen.getByTestId('plan-check-not-checked')).toHaveTextContent('The check was stopped before it got here.')
  })

  it('offers the cover sheet as the next step once every finding is decided', () => {
    const done = finishedPlanCheckFixture()
    show({ ...done, findingList: done.findingList.map((finding) => ({ ...finding, status: finding.status === 'proposed' ? ('open' as const) : finding.status })) })
    expect(within(screen.getByTestId('plan-check-result')).getByRole('heading', { level: 2 })).toHaveTextContent('All findings decided')
    expect(screen.getByTestId('plan-check-cover-sheet')).toHaveTextContent('Download cover sheet')
    expect(screen.queryByRole('button', { name: /^Confirm finding/ })).toBeNull()
  })

  it('confirms a finding as the annotation’s own decision', async () => {
    const user = userEvent.setup()
    show(finishedPlanCheckFixture())
    await user.click(screen.getByRole('button', { name: 'Confirm finding 4' }))
    expect(updateAnnotation).toHaveBeenCalledWith(FIXTURE_DOCUMENT, '00000000-0000-4000-8000-000000000a01', { status: 'open', expectedStatus: 'proposed' })
  })

  it('says in the chat card what is left to decide and what could not be checked', async () => {
    const done = finishedPlanCheckFixture()
    inEnglish(<PlanCheckCard projectId={FIXTURE_PROJECT} checkId={FIXTURE_CHECK} title={done.title} client={client({ get: vi.fn(async () => done) })} />)
    expect(await screen.findByTestId('plan-check-card-line')).toHaveTextContent('2 findings need your decision')
    expect(screen.getByText('One point couldn’t be checked')).toBeInTheDocument()
    expect(screen.getByTestId('plan-check-card-open')).toHaveTextContent('Open results')
  })
})
