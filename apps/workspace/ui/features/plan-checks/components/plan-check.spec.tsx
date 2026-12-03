import { describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen, waitFor, within } from '@testing-library/react'
import { I18nProvider } from '@/i18n'
import { setFindingAside, undoFindingSetAside } from '@/lib/annotations/client'
import { PlanCheckRequestError, type PlanCheckClient } from '@/lib/plan-checks/client'
import { FIXTURE_CHECK, FIXTURE_DOCUMENT, FIXTURE_PROJECT, finishedPlanCheckFixture, planCheckFixture } from '../fixtures'
import { PlanCheckDialog } from './plan-check-dialog'
import { PlanCheckPage } from './plan-check-page'
import { PlanCheckPlan } from './plan-check-plan'

const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn() }), usePathname: () => '/app' }))
vi.mock('@/hooks/use-is-mobile', () => ({ useIsMobile: () => false }))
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
    await user.click(screen.getAllByTestId('plan-check-role')[1])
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
      points: ['Room areas against the room schedule', 'Usable areas per unit match'],
    })
    expect(await screen.findByTestId('plan-check-plan')).toBeInTheDocument()
    expect(api.start).not.toHaveBeenCalled()
  })

  it('starts the check on Start and goes to its page', async () => {
    const user = userEvent.setup()
    const api = client()
    inEnglish(<PlanCheckDialog open onOpenChange={() => {}} projectId={FIXTURE_PROJECT} files={files} client={api} />)
    await user.click(screen.getByRole('button', { name: 'See check plan' }))
    await user.click(await screen.findByRole('button', { name: 'Start' }))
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
    expect(within(files).getByText(/Revision 3 · current revision · Checked · all pages/)).toBeInTheDocument()
    expect(screen.getByText('Room areas against the room schedule')).toBeInTheDocument()
    expect(screen.getByText(/Outside the focus: Dimensions and levels/)).toBeInTheDocument()
    expect(screen.getByTestId('plan-check-effort')).toHaveTextContent('about 5–13 minutes')
    expect(screen.getByText(/Proposed by/)).toBeInTheDocument()
  })

  it('edits the points and saves them as a list', async () => {
    const user = userEvent.setup()
    const props = plan()
    await user.click(screen.getByRole('button', { name: 'Change' }))
    await user.click(screen.getByRole('button', { name: 'Remove check point 2' }))
    await user.click(screen.getByRole('button', { name: 'Add check point' }))
    await user.type(screen.getByRole('textbox', { name: 'Check point 2' }), 'Door widths')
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
    expect(screen.getByRole('button', { name: 'Start' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Discard' }))
    expect(props.onDiscard).not.toHaveBeenCalled()
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Discard' }))
    expect(props.onDiscard).toHaveBeenCalled()
  })
})

describe('the check’s page', () => {
  it('groups the findings, opens each at its place and lists what was not checked', async () => {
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
    expect(screen.getByTestId('plan-check-progress')).toHaveTextContent('2 of 2 check points')
    expect(within(screen.getByTestId('plan-check-group-deviation')).getAllByTestId('plan-check-finding')).toHaveLength(2)
    await user.click(screen.getByRole('button', { name: /Deviation, Ground floor.pdf, page 1: Room 0.12/ }))
    expect(openPlace).toHaveBeenCalledWith({
      documentId: finishedPlanCheckFixture().findingList[0].documentId,
      annotationId: finishedPlanCheckFixture().findingList[0].annotationId,
    })
    const notChecked = screen.getByTestId('plan-check-not-checked')
    expect(notChecked).toHaveTextContent('Usable areas per unit match')
    expect(notChecked).toHaveTextContent('The room schedule states no usable areas per unit.')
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
    await user.click(within(first).getByRole('button', { name: 'Set No. 4 aside' }))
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
    expect(aside).toHaveTextContent('Set aside · Agreed with the client · Built-in wardrobe, agreed on site 28.11.')
    expect(within(screen.getByTestId('plan-check-group-deviation')).queryByText(/Room 0.21/)).toBeNull()
    await user.click(within(aside).getByRole('button', { name: 'Undo setting No. 7 aside' }))
    expect(undoFindingSetAside).toHaveBeenCalledWith(FIXTURE_DOCUMENT, '00000000-0000-4000-8000-000000000a04')
  })

  it('says so on the row when the undo did not work', async () => {
    const user = userEvent.setup()
    vi.mocked(undoFindingSetAside).mockRejectedValueOnce(new Error('409'))
    page()
    const aside = screen.getByTestId('plan-check-group-set-aside')
    await user.click(within(aside).getByRole('button', { name: 'Undo setting No. 7 aside' }))
    expect(await within(aside).findByRole('alert')).toHaveTextContent('That did not work. Please try again.')
  })

  it('says quietly what it did not raise again, and shows them with their reasons on request', async () => {
    const user = userEvent.setup()
    page()
    const earlier = screen.getByTestId('not-raised-earlier')
    expect(earlier).toHaveTextContent('2 set aside earlier, not raised again')
    await user.click(within(earlier).getByText('Show'))
    const items = within(earlier).getAllByTestId('not-raised-earlier-item')
    expect(items[0]).toHaveTextContent('No. 2 · Ground floor.pdf · page 1 · Intended · Anna Weber')
    expect(items[1]).toHaveTextContent('Not relevant here · Shafts are not listed in the room schedule.')
  })
})
