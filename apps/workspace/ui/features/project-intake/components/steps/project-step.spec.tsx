import { fireEvent, render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  createFixtureParticipantsClient,
  PROJECT_STEP_FIXTURES,
  type ProjectStepState,
} from '@/app/dev/_fixtures/project-setup-project'
import type { ParticipantsClient } from '@/lib/projects/participants-client'
import type { SiteResolutionClient } from '@/lib/site-resolution/client'
import type { RegisterSite } from '@/lib/site-resolution/wire'
import type { ComponentProps } from 'react'
import { SetupFooter, StepFooterProvider, useStepFooterChannel } from '../setup-frame'
import { ProjectStep } from './project-step'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))

function renderStep(
  state: ProjectStepState,
  overrides: { client?: ParticipantsClient; onDecide?: () => Promise<boolean>; siteClient?: SiteResolutionClient; onRefresh?: () => Promise<void> } = {}
) {
  const fixture = PROJECT_STEP_FIXTURES[state]
  const onNext = vi.fn()
  const onDecide = vi.fn(overrides.onDecide ?? (async () => true))
  const client = overrides.client ?? createFixtureParticipantsClient(state)
  render(
    <Framed
      view={fixture.view}
      projectId={fixture.view.projectId}
      busy={false}
      canDecide={fixture.view.canDecide}
      canUpload
      uploading={false}
      onDecide={onDecide}
      onFiles={vi.fn()}
      onReread={vi.fn()}
      onRefresh={overrides.onRefresh}
      onNext={onNext}
      onGoTo={vi.fn()}
      client={client}
      siteClient={overrides.siteClient}
    />
  )
  return { onNext, onDecide, client }
}

function Framed(props: ComponentProps<typeof ProjectStep>) {
  const { channel, progress, ownsPrimary, slotRef } = useStepFooterChannel()
  return (
    <StepFooterProvider value={channel}>
      <ProjectStep {...props} />
      <SetupFooter step="project" progress={progress} ownsPrimary={ownsPrimary} slotRef={slotRef} />
    </StepFooterProvider>
  )
}

const people = () => screen.getAllByTestId('project-step-person')

describe('ProjectStep', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ enabled: false, results: [] })))
  })
  afterEach(() => vi.unstubAllGlobals())

  test('a past project read for reference says it closes after the review, with its period', async () => {
    renderStep('closing')
    await waitFor(() => expect(screen.getByTestId('project-step-status')).toHaveTextContent(/Completed, closes after the review · Mar 2019 – Aug 2022/))
  })

  test('a project in planning asks its start; closing a project is left to the overview', async () => {
    renderStep('fresh')
    const stage = await screen.findByTestId('project-step-stage')
    expect(stage).toHaveAttribute('data-stage', 'planning')
    expect(within(stage).getByRole('radio', { name: 'In planning' })).toHaveAttribute('aria-checked', 'true')
    expect(within(stage).getByRole('radio', { name: 'Closed' })).toBeDisabled()
    expect(screen.getByTestId('project-step-start')).toBeInTheDocument()
    expect(screen.queryByTestId('project-step-filed-on')).not.toBeInTheDocument()
  })

  test('filing records that no decision has come yet and asks the filing day', async () => {
    const user = userEvent.setup()
    const { onDecide } = renderStep('fresh')
    await user.click(await screen.findByRole('radio', { name: 'Filed' }))
    expect(onDecide).toHaveBeenCalledWith([{ key: 'decided_on@p1', action: 'answer', value: 'pending' }])
    expect(screen.getByTestId('project-step-filed-on')).toBeInTheDocument()
    expect(screen.queryByTestId('project-step-decided-on')).not.toBeInTheDocument()
    expect(screen.queryByTestId('project-step-start')).not.toBeInTheDocument()
  })

  test('a filed project shows its filing day; approved asks the decision day too, and either may be unknown', async () => {
    const user = userEvent.setup()
    const { onDecide } = renderStep('team')
    expect(await screen.findByTestId('project-step-stage')).toHaveAttribute('data-stage', 'filed')
    expect(screen.getByLabelText('Filed on')).toHaveValue('11/14/2024')
    await user.clear(screen.getByLabelText('Filed on'))
    await user.type(screen.getByLabelText('Filed on'), '02/31/2025{Enter}')
    expect(screen.getByRole('alert')).toHaveTextContent('There is no 02/31/2025.')
    expect(onDecide).not.toHaveBeenCalled()
    await user.clear(screen.getByLabelText('Filed on'))
    await user.type(screen.getByLabelText('Filed on'), '02/28/2025{Enter}')
    expect(onDecide).toHaveBeenLastCalledWith([expect.objectContaining({ key: 'filed_on@p1', value: '2025-02-28' })])
    await user.click(screen.getByRole('radio', { name: 'Approved' }))
    expect(onDecide).toHaveBeenLastCalledWith([
      { key: 'decided_on@p1', action: 'clear' },
      { key: 'decided_on@p1', action: 'unknown' },
    ])
    const decided = screen.getByTestId('project-step-decided-on')
    await user.click(within(decided).getByRole('button', { name: "I don't know" }))
    expect(onDecide).toHaveBeenLastCalledWith([
      { key: 'decided_on@p1', action: 'clear' },
      { key: 'decided_on@p1', action: 'unknown' },
    ])
  })

  test('a stage that could not be saved is not shown as chosen', async () => {
    const user = userEvent.setup()
    renderStep('fresh', { onDecide: async () => false })
    await user.click(await screen.findByRole('radio', { name: 'Filed' }))
    await waitFor(() => expect(screen.getByTestId('project-step-stage')).toHaveAttribute('data-stage', 'planning'))
    expect(screen.queryByTestId('project-step-filed-on')).not.toBeInTheDocument()
  })

  test('a reader sees the stage and its days, and changes nothing', async () => {
    renderStep('viewer')
    const stage = await screen.findByTestId('project-step-stage')
    expect(within(stage).getByRole('radio', { name: 'Filed' })).toBeDisabled()
    expect(screen.getByTestId('project-step-filed-on')).toHaveTextContent('Nov 14, 2024')
  })

  test('a past project is closed, with its start and end', async () => {
    renderStep('closing')
    const stage = await screen.findByTestId('project-step-stage')
    expect(stage).toHaveAttribute('data-stage', 'closed')
    expect(screen.getByTestId('project-step-start')).toHaveTextContent('Mar 2019')
    expect(screen.getByTestId('project-step-end')).toHaveTextContent('Aug 2022')
  })

  test('the description is changed in a sheet, through the review’s decisions, as the person’s answer', async () => {
    const user = userEvent.setup()
    const { onDecide } = renderStep('fresh')
    await user.click(await screen.findByRole('button', { name: 'Edit project' }))
    const sheet = await screen.findByRole('dialog', { name: 'Edit project' })
    expect(within(sheet).getByRole('link', { name: 'Go to the project overview' })).toHaveAttribute('href', `/app/projects/${PROJECT_STEP_FIXTURES.fresh.view.projectId}`)
    const description = within(sheet).getByLabelText('Short project description')
    await user.clear(description)
    await user.type(description, 'Zubau eines Stiegenhauses')
    await user.click(within(sheet).getByRole('button', { name: 'Save' }))
    expect(onDecide).toHaveBeenCalledWith([{ key: 'context_description', action: 'answer', value: 'Zubau eines Stiegenhauses' }])
    await waitFor(() => expect(screen.queryByTestId('project-step-facts-form')).not.toBeInTheDocument())
  })

  test('an emptied description is not dropped without a word', async () => {
    const { toast } = await import('sonner')
    const user = userEvent.setup()
    const { onDecide } = renderStep('closing')
    await user.click(await screen.findByRole('button', { name: 'Edit project' }))
    const sheet = await screen.findByRole('dialog', { name: 'Edit project' })
    await user.clear(within(sheet).getByLabelText('Short project description'))
    await user.click(within(sheet).getByRole('button', { name: 'Save' }))
    expect(onDecide).not.toHaveBeenCalled()
    expect(toast.info).toHaveBeenCalledWith('An empty field does not delete what is stored. It was kept.')
  })

  test('the address is picked from the register: the site is set by its id and shown as checked, with its authority and attribution; a failed refresh still closes the sheet', async () => {
    const user = userEvent.setup()
    const site: RegisterSite = {
      addressId: 'at-bev:42',
      label: 'Herrengasse 16, 8010 Graz',
      country: 'AT',
      state: { territoryId: 'AT-6', name: 'Steiermark', federalState: 'styria' },
      municipality: { territoryId: 'AT:gkz:60101', name: 'Graz', code: '60101' },
      locality: 'Graz',
      postcode: '8010',
      chain: [],
      register: { id: 'at-bev', referenceDate: '2025-10-01', attribution: 'Register attribution, 2025-10-01' },
      authority: { status: 'undetermined', reason: 'no_rule' },
    }
    const siteClient: SiteResolutionClient = {
      resolve: vi.fn(),
      search: vi.fn(async () => ({ register: true, attribution: site.register.attribution, suggestions: [{ kind: 'address' as const, site }] })),
      setSite: vi.fn(async () => ({ resolution: { status: 'verified' as const, typed: site.label, site }, profileVersion: 2 })),
    }
    const onRefresh = vi.fn(async () => {
      throw new Error('refresh failed')
    })
    const { onDecide } = renderStep('fresh', { siteClient, onRefresh })
    await user.click(await screen.findByRole('button', { name: 'Edit project' }))
    const sheet = await screen.findByRole('dialog', { name: 'Edit project' })
    const field = within(sheet).getByRole('combobox', { name: 'Address' })
    await user.clear(field)
    await user.type(field, 'Herrengasse 16')
    const option = await within(sheet).findByRole('option', { name: /Herrengasse 16, 8010 Graz/ })
    expect(option).toHaveAttribute('data-source', 'register')
    expect(within(sheet).getByTestId('create-project-address-attribution')).toHaveTextContent('Register attribution, 2025-10-01')
    await user.click(option)
    expect(within(sheet).getByTestId('site-check')).toHaveAttribute('data-check', 'register')
    expect(within(sheet).getByTestId('site-check-authority')).toHaveTextContent('Building authority not determined yet')
    await user.click(within(sheet).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(siteClient.setSite).toHaveBeenCalledWith(PROJECT_STEP_FIXTURES.fresh.view.projectId, { addressId: 'at-bev:42' }))
    expect(onRefresh).toHaveBeenCalled()
    expect(onDecide).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByTestId('project-step-facts-form')).not.toBeInTheDocument())
  })

  test('a unit typed key by key after a picked address keeps it checked and is saved with its id; an edited line is checked again', async () => {
    const user = userEvent.setup()
    const site = { addressId: 'at-bev:wald-28', label: 'Waldweg Hollabrunn 28, 2020 Hollabrunn', country: 'AT', state: null, municipality: { territoryId: 'AT:gkz:31022', name: 'Hollabrunn', code: '31022' }, locality: 'Hollabrunn', postcode: '2020', register: { id: 'at-bev', referenceDate: '2026-04-01', attribution: 'BEV' } }
    const resolved = { ...site, label: 'Waldweg Hollabrunn 28/3, 2020 Hollabrunn', unit: '/3', chain: [], authority: { status: 'undetermined' as const, reason: 'no_rule' as const } }
    const siteClient: SiteResolutionClient = {
      resolve: vi.fn(async () => ({ status: 'verified' as const, typed: 'Waldweg 28/3, 2020 Hollabrunn', site: resolved })),
      search: vi.fn(async () => ({ register: true, attribution: 'BEV', suggestions: [{ kind: 'address' as const, site }] })),
      setSite: vi.fn(async () => ({ resolution: { status: 'verified' as const, typed: resolved.label, site: resolved }, profileVersion: 2 })),
    }
    renderStep('fresh', { siteClient })
    await user.click(await screen.findByRole('button', { name: 'Edit project' }))
    const sheet = await screen.findByRole('dialog', { name: 'Edit project' })
    const field = within(sheet).getByRole('combobox', { name: 'Address' })
    await user.clear(field)
    await user.type(field, 'Waldweg 28')
    await user.click(await within(sheet).findByRole('option', { name: /Waldweg Hollabrunn 28, 2020 Hollabrunn/ }))
    await user.type(field, '/2', { initialSelectionStart: 21, initialSelectionEnd: 21 })
    expect(field).toHaveValue('Waldweg Hollabrunn 28/2, 2020 Hollabrunn')
    expect(within(sheet).getByTestId('site-check')).toHaveAttribute('data-check', 'register')
    expect(within(sheet).getByRole('img', { name: 'Checked in the address register' })).toBeInTheDocument()
    expect(field).toHaveAccessibleDescription(/Checked in the address register.*Hollabrunn/)

    fireEvent.change(field, { target: { value: 'Waldweg 28/3, 2020 Hollabrunn' } })
    await waitFor(() => expect(siteClient.resolve).toHaveBeenCalledWith('Waldweg 28/3, 2020 Hollabrunn', expect.anything()))
    await waitFor(() => expect(within(sheet).getByTestId('site-check')).toHaveAttribute('data-check', 'register'))
    await user.click(within(sheet).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(siteClient.setSite).toHaveBeenCalledWith(PROJECT_STEP_FIXTURES.fresh.view.projectId, { typed: 'Waldweg 28/3, 2020 Hollabrunn' }))
  })

  test('the creator is already in, marked as the reader, with a role they cannot change here', async () => {
    renderStep('fresh')
    await waitFor(() => expect(people()).toHaveLength(1))
    const me = people()[0]
    expect(within(me).getByText('You')).toBeInTheDocument()
    expect(within(me).getByTestId('project-step-role')).toHaveTextContent('Admin')
    expect(within(me).queryByRole('button', { name: /role in the project/ })).not.toBeInTheDocument()
  })

  test('adds a colleague from the office with a role and a Funktion', async () => {
    const user = userEvent.setup()
    const { client } = renderStep('fresh')
    const setRole = vi.spyOn(client, 'setRole')
    const savePerson = vi.spyOn(client, 'savePerson')
    await user.click(await screen.findByRole('button', { name: 'Colleague' }))
    const sheet = await screen.findByRole('dialog', { name: 'Colleague from the office' })
    await user.click(within(sheet).getByRole('combobox', { name: 'Person from the office' }))
    await user.click(await screen.findByRole('option', { name: /Sophie Hartl/ }))
    await user.click(within(sheet).getByRole('button', { name: 'Structural engineering' }))
    await user.click(within(sheet).getByRole('button', { name: 'Add' }))

    expect(setRole).toHaveBeenCalledWith(PROJECT_STEP_FIXTURES.fresh.view.projectId, 'om-user-sh', 'project-editor')
    expect(savePerson).toHaveBeenCalledWith(
      PROJECT_STEP_FIXTURES.fresh.view.projectId,
      expect.objectContaining({ name: 'Sophie Hartl', function: 'Structural engineering', userId: 'user-sh' }),
      null
    )
    await waitFor(() => expect(people()).toHaveLength(2))
    expect(people()[1]).toHaveTextContent(/Sophie Hartl.*Structural engineering · Editor/)
    expect(within(people()[1]).getByRole('button', { name: "Sophie Hartl's role in the project" })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('a colleague added whose function could not be saved is said to be in', async () => {
    const { toast } = await import('sonner')
    const user = userEvent.setup()
    const client = createFixtureParticipantsClient('fresh')
    vi.spyOn(client, 'savePerson').mockRejectedValue(new Error('down'))
    renderStep('fresh', { client })
    await user.click(await screen.findByRole('button', { name: 'Colleague' }))
    const sheet = await screen.findByRole('dialog', { name: 'Colleague from the office' })
    await user.click(within(sheet).getByRole('combobox', { name: 'Person from the office' }))
    await user.click(await screen.findByRole('option', { name: /Sophie Hartl/ }))
    await user.click(within(sheet).getByRole('button', { name: 'Structural engineering' }))
    await user.click(within(sheet).getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(toast.warning).toHaveBeenCalledWith('Sophie Hartl was added to the project, but the function was not saved.'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  test('adds an external person without a workspace account, with a Funktion and a company', async () => {
    const user = userEvent.setup()
    renderStep('fresh')
    await user.click(await screen.findByRole('button', { name: 'External person' }))
    const sheet = await screen.findByRole('dialog', { name: 'External person' })
    await user.type(within(sheet).getByLabelText('Name'), 'DI Paul Gruber')
    await user.type(within(sheet).getByLabelText('Function in the project'), 'Bauphysik')
    await user.type(within(sheet).getByLabelText('Company'), 'Gruber Bauphysik OG')
    await user.click(within(sheet).getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(people()).toHaveLength(2))
    expect(people()[1]).toHaveAttribute('data-kind', 'added')
    expect(people()[1]).toHaveTextContent(/DI Paul Gruber.*External.*Bauphysik · Gruber Bauphysik OG/)
  })

  test('former members are folded under the list and not counted', async () => {
    const user = userEvent.setup()
    renderStep('team')
    await waitFor(() => expect(people()).toHaveLength(5))
    expect(screen.getByTestId('project-step-people-count')).toHaveTextContent('5')
    await user.click(screen.getByRole('button', { name: '1 former member' }))
    expect(people()).toHaveLength(6)
    expect(people()[5]).toHaveAttribute('data-kind', 'former')
  })

  test('taking a colleague off the project asks first and keeps them as a former member', async () => {
    const user = userEvent.setup()
    renderStep('team')
    await user.click(await screen.findByRole('button', { name: "Andreas Berger's role in the project" }))
    await user.click(await screen.findByRole('menuitem', { name: 'Remove from project' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Remove Andreas Berger from the project?')
    await user.click(within(dialog).getByRole('button', { name: 'Remove from project' }))
    await user.click(await screen.findByRole('button', { name: '2 former members' }))
    await waitFor(() => expect(screen.getByText('Andreas Berger').closest('li')).toHaveAttribute('data-kind', 'former'))
  })

  test('a refusal for the last admin is named', async () => {
    const { toast } = await import('sonner')
    const user = userEvent.setup()
    const client = createFixtureParticipantsClient('team')
    const { RequestError } = await import('@/lib/api/json-client')
    vi.spyOn(client, 'setRole').mockRejectedValue(new RequestError(409, 'CONFLICT', 'keep one', 'last-admin'))
    renderStep('team', { client })
    await user.click(await screen.findByRole('button', { name: "Andreas Berger's role in the project" }))
    await user.click(await screen.findByRole('menuitemradio', { name: 'Viewer' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/at least one person with the Admin role/)))
  })

  test('a reader who may neither edit nor manage sees everyone and is offered nothing', async () => {
    renderStep('viewer')
    await waitFor(() => expect(people()).toHaveLength(5))
    expect(screen.queryByRole('button', { name: 'External person' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Colleague' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit project' })).not.toBeInTheDocument()
    expect(screen.queryAllByRole('button', { name: /role in the project|^Edit / })).toHaveLength(0)
    expect(screen.getByText(/People can be added by whoever may edit the project/)).toBeInTheDocument()
  })

  test('says so when the people cannot be read, and the footer’s way on stays', async () => {
    const user = userEvent.setup()
    const client = createFixtureParticipantsClient('fresh')
    vi.spyOn(client, 'peopleRecord').mockRejectedValue(new Error('down'))
    const { onNext } = renderStep('fresh', { client })
    expect(await screen.findByText('The people could not be loaded.')).toBeInTheDocument()
    const footer = screen.getByTestId('intake-setup-footer')
    await user.click(within(footer).getByRole('button', { name: /Continue to filing/ }))
    expect(onNext).toHaveBeenCalledOnce()
  })
})
