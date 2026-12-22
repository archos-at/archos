import { render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { TaskView } from '@/lib/tasks/task-wire'
import { ScheduleWizard } from './schedule-wizard'

const createJob = vi.fn()
const updateJob = vi.fn()
const runJob = vi.fn()

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}))

vi.mock('@/adapters/api/jobs-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/adapters/api/jobs-client')>()
  return {
    ...actual,
    createJob: (...args: unknown[]) => createJob(...args),
    updateJob: (...args: unknown[]) => updateJob(...args),
    runJob: (...args: unknown[]) => runJob(...args),
  }
})

import { toast } from 'sonner'
import { PRODUCT_NAME } from '@/lib/brand'

vi.mock('@/adapters/api/data-sources-client', () => ({
  createDataSourcesClient: () => ({
    getDataSources: async () => ({
      data_sources: [{ id: 'ris', name: 'RIS-Rechtstexte', description: 'Geltendes Recht' }],
    }),
  }),
}))

beforeEach(() => {
  createJob.mockReset().mockResolvedValue({ id: 'job-new' })
  updateJob.mockReset().mockResolvedValue({ id: 'job-new' })
  runJob.mockReset().mockResolvedValue({})
})

afterEach(() => {
  vi.restoreAllMocks()
})

function wizard() {
  const onSaved = vi.fn()
  const onCancel = vi.fn()
  const utils = render(
    <ScheduleWizard projectId="p1" job={null} onSaved={onSaved} onCancel={onCancel} />,
  )
  return { ...utils, onSaved, onCancel, user: userEvent.setup() }
}

const next = () => screen.getByTestId('wizard-next')

describe('step 1 — one required answer', () => {
  test('cannot be left empty — the one place the wizard blocks', async () => {
    const { user } = wizard()
    expect(next()).toBeDisabled()
    await user.type(screen.getByLabelText(/The request/), 'Prüfe die Brandschutzpunkte')
    expect(next()).toBeEnabled()
  })

  test('moving on accepts the proposed name', async () => {
    const { user } = wizard()
    await user.type(screen.getByLabelText(/The request/), 'Brandschutz prüfen')
    await user.click(next())
    await user.click(screen.getByRole('button', { name: /^Back$/ }))
    expect(screen.getByLabelText(/^Name/)).toHaveValue('Brandschutz prüfen')
  })

  test('…but never overwrites a name the reader typed', async () => {
    const { user } = wizard()
    await user.type(screen.getByLabelText(/The request/), 'Brandschutz prüfen')
    await user.type(screen.getByLabelText(/^Name/), 'Mein Name')
    await user.click(next())
    await user.click(screen.getByRole('button', { name: /^Back$/ }))
    expect(screen.getByLabelText(/^Name/)).toHaveValue('Mein Name')
  })
})

describe('step 2 — the cadence, made checkable', () => {
  async function toSchedule() {
    const harness = wizard()
    await harness.user.type(screen.getByLabelText(/The request/), 'Brandschutz prüfen')
    await harness.user.click(next())
    return harness
  }

  test('shows real upcoming fire times, not a restatement of the cron', async () => {
    await toSchedule()
    const panel = screen.getByTestId('wizard-upcoming')
    await waitFor(() => expect(within(panel).getAllByRole('listitem').length).toBeGreaterThan(0))
  })

  test('the times follow the cadence the reader picks', async () => {
    const { user } = await toSchedule()
    const panel = screen.getByTestId('wizard-upcoming')
    await waitFor(() => expect(within(panel).getAllByRole('listitem')).toHaveLength(3))
    const weekly = within(panel).getAllByRole('listitem').map((item) => item.textContent)

    await user.click(screen.getByTestId('wizard-frequency-daily'))
    await waitFor(() => {
      const daily = within(screen.getByTestId('wizard-upcoming'))
        .getAllByRole('listitem')
        .map((item) => item.textContent)
      expect(daily).not.toEqual(weekly)
    })
  })

  test('a manual task shows no fire times, because there are none', async () => {
    const { user } = await toSchedule()
    await user.click(screen.getByTestId('cadence-manual'))
    expect(screen.queryByTestId('wizard-upcoming')).not.toBeInTheDocument()
  })

  test('a one-shot asks for a date and previews the single run it will do', async () => {
    const { user } = await toSchedule()
    await user.click(screen.getByTestId('cadence-once'))

    expect(screen.queryByTestId('wizard-frequency-daily')).not.toBeInTheDocument()
    const due = screen.getByLabelText(/Due date/)
    expect(due).toHaveValue()

    const panel = screen.getByTestId('wizard-upcoming')
    await waitFor(() => expect(within(panel).getAllByRole('listitem')).toHaveLength(1))
  })
})

describe('step 3 — what will happen, then one button', () => {
  async function toReview(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText(/The request/), 'Brandschutz prüfen')
    await user.click(next())
    await user.click(next())
  }

  test('states the commitment as a sentence before anything is saved', async () => {
    const { user } = wizard()
    await toReview(user)
    expect(screen.getByTestId('wizard-review-sentence')).toHaveTextContent(
      new RegExp(`${PRODUCT_NAME} researches a report .* and files it in the project`),
    )
    expect(createJob).not.toHaveBeenCalled()
  })

  test('composes the payload from the answers, once', async () => {
    const { user, onSaved } = wizard()
    await toReview(user)
    await user.click(screen.getByRole('button', { name: /Create task/ }))
    await waitFor(() => expect(createJob).toHaveBeenCalledTimes(1))
    expect(createJob).toHaveBeenCalledWith(
      'p1',
      expect.objectContaining({
        name: 'Brandschutz prüfen',
        prompt: 'Brandschutz prüfen',
        scheduleCron: '0 6 * * 1',
        skillName: null,
        enabled: true,
      }),
    )
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
  })

  test('sends the due date and no cron when the task runs once', async () => {
    const { user } = wizard()
    await user.type(screen.getByLabelText(/The request/), 'Brandschutz prüfen')
    await user.click(next())
    await user.click(screen.getByTestId('cadence-once'))
    await user.click(next())
    await user.click(screen.getByRole('button', { name: /^Create task$/ }))

    await waitFor(() => expect(createJob).toHaveBeenCalledTimes(1))
    const payload = createJob.mock.calls[0][1]
    expect(payload.scheduleCron).toBeNull()
    expect(typeof payload.dueAt).toBe('string')
    expect(new Date(payload.dueAt).getTime()).toBeGreaterThan(Date.now())
  })

  test('save and run now fires the task once, after it exists', async () => {
    const { user } = wizard()
    await toReview(user)
    await user.click(screen.getByTestId('wizard-save-and-run'))

    await waitFor(() => expect(runJob).toHaveBeenCalledWith('p1', 'job-new'))
    expect(createJob).toHaveBeenCalledTimes(1)
  })

  test('plain save does not fire anything', async () => {
    const { user } = wizard()
    await toReview(user)
    await user.click(screen.getByRole('button', { name: /^Create task$/ }))

    await waitFor(() => expect(createJob).toHaveBeenCalledTimes(1))
    expect(runJob).not.toHaveBeenCalled()
  })

  test('a refused schedule sends the reader back to the schedule, with the reason', async () => {
    const { JobApiError } = await import('@/adapters/api/jobs-client')
    createJob.mockRejectedValueOnce(
      new JobApiError('Failed to create job: 422', 422, 'UNPROCESSABLE', 'Minimum interval is 1 hour.')
    )
    const { user } = wizard()
    await toReview(user)
    await user.click(screen.getByRole('button', { name: /^Create task$/ }))

    await waitFor(() => expect(screen.getByTestId('wizard-step-schedule')).toBeInTheDocument())
    expect(screen.getByText('Minimum interval is 1 hour.')).toBeInTheDocument()
  })

  test('a failed first run leaves the save reported as the success it was', async () => {
    runJob.mockRejectedValueOnce(new Error('backend down'))
    const { user, onSaved } = wizard()
    await toReview(user)
    await user.click(screen.getByTestId('wizard-save-and-run'))

    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(toast.error).not.toHaveBeenCalled()
    expect(toast.warning).toHaveBeenCalled()
  })
})

describe('the rail', () => {
  test('offers a jump back to a step already answered, and loses nothing', async () => {
    const { user } = wizard()
    await user.type(screen.getByLabelText(/The request/), 'Brandschutz prüfen')
    await user.click(next())
    await user.click(screen.getByRole('button', { name: '1. Task' }))
    expect(screen.getByLabelText(/The request/)).toHaveValue('Brandschutz prüfen')
  })

  test('does NOT offer a jump past a question nobody has answered', () => {
    wizard()
    expect(screen.getByRole('button', { name: '3. Review' })).toBeDisabled()
  })
})

describe('a wizard set up from a template that needs files', () => {
  const draft = {
    name: 'Dateien abgleichen',
    prompt: 'Gleiche mit Listen-Abgleich die Dateien der Grundlage ab.',
    grounding: {
      documents: [{ documentId: '00000000-0000-4000-8000-000000000001', name: 'Raumliste V3.xlsx' }],
      guidelines: [],
    },
    cadence: 'manual' as const,
    template: {
      id: 'builtin:compare-files',
      name: 'Dateien abgleichen',
      source: 'builtin' as const,
      skillName: 'listen-abgleich',
      minDocuments: 2,
      guidelineNeed: 'optional' as const,
      suggestedGuidelines: [],
    },
  }

  test('holds Next until enough files are chosen, and says why beside it', () => {
    render(<ScheduleWizard projectId="p1" job={null} draft={draft} onSaved={vi.fn()} onCancel={vi.fn()} />)
    expect(next()).toBeDisabled()
    expect(screen.getByTestId('wizard-next-reason')).toHaveTextContent('Choose 1 more file')
  })

  test('review names the basis and the skill, and drops the data sources', async () => {
    const user = userEvent.setup()
    const enough = {
      ...draft,
      grounding: {
        documents: [
          ...draft.grounding.documents,
          { documentId: '00000000-0000-4000-8000-000000000002', name: 'Raumliste V4.pdf' },
        ],
        guidelines: [],
      },
    }
    render(<ScheduleWizard projectId="p1" job={null} draft={enough} onSaved={vi.fn()} onCancel={vi.fn()} />)
    await user.click(next())
    await user.click(next())
    expect(screen.getByTestId('wizard-review-sentence')).toHaveTextContent(
      `On every run ${PRODUCT_NAME} reads only the basis below and works with Listen-Abgleich.`,
    )
    expect(screen.getByTestId('wizard-review-documents')).toHaveTextContent('Raumliste V3.xlsx, Raumliste V4.pdf')
    expect(screen.queryByText('Data sources')).toBeNull()
    expect(createJob).not.toHaveBeenCalled()
  })
})

describe('a basis file the editor may not open', () => {
  test('is announced as staying, not named', async () => {
    const job = {
      id: 't1',
      projectId: 'p1',
      name: 'Honorar prüfen',
      prompt: 'Prüfe das Honorar.',
      skillName: null,
      output: 'chat',
      dataSources: null,
      grounding: { documents: [], guidelines: [], hiddenDocuments: 1 },
      pinnedAt: null,
      templateId: null,
      template: null,
      enabled: true,
      scheduleCron: null,
      scheduleTimezone: 'Europe/Vienna',
      dueAt: null,
      nextRunAt: null,
      lastRunAt: null,
      createdBy: 'u1',
      createdAt: '2026-11-20T09:00:00.000Z',
      updatedAt: '2026-11-20T09:00:00.000Z',
    } satisfies TaskView
    render(<ScheduleWizard projectId="p1" job={job} onSaved={vi.fn()} onCancel={vi.fn()} />)
    expect(await screen.findByTestId('grounding-hidden')).toHaveTextContent('It stays when you save.')
    expect(screen.queryByTestId('grounding-empty')).toBeNull()
  })
})
