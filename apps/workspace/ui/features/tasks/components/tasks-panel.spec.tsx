import type { ReactNode } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Job } from '@/adapters/api/jobs-client'
import { TASKS_POLL_MS, TasksPanel } from './tasks-panel'
import type { TaskRunView } from '../lib/task-view'

vi.mock('@/components/shell/project-section-frame', () => ({
  ProjectSectionActions: ({ children }: { children: ReactNode }) => <>{children}</>,
  ProjectSectionTabs: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

vi.mock('@/features/jobs/components/schedule-wizard', () => ({
  ScheduleWizard: ({
    onSaved,
    onCancel,
    draft,
  }: {
    onSaved: (job: unknown) => void
    onCancel: () => void
    draft?: { name: string; template?: { id: string } } | null
  }) => (
    <div data-testid="schedule-wizard" data-template-id={draft?.template?.id ?? ''}>
      {draft?.name}
      <button
        type="button"
        data-testid="wizard-saved"
        onClick={() =>
          onSaved({
            id: 'job-saved',
            projectId: 'proj-1',
            name: 'Neu angelegt',
            prompt: 'Vergleiche.',
            skillName: null,
            output: 'chat',
            dataSources: null,
            grounding: null,
            pinnedAt: null,
            templateId: null,
            enabled: true,
            scheduleCron: null,
            scheduleTimezone: 'Europe/Vienna',
            dueAt: null,
            nextRunAt: null,
            lastRunAt: null,
            createdBy: 'user_anna',
            createdAt: '2026-12-08T09:00:00.000Z',
            updatedAt: '2026-12-08T09:00:00.000Z',
          })
        }
      >
        saved
      </button>
      <button type="button" data-testid="wizard-cancelled" onClick={onCancel}>
        cancel
      </button>
    </div>
  ),
}))

vi.mock('@/features/jobs/components/schedule-timetable', () => ({
  ScheduleTimetable: ({ onSelect }: { onSelect: (job: Job) => void }) => (
    <div data-testid="schedule-timetable">
      <button
        type="button"
        data-testid="timetable-select"
        onClick={() => onSelect(jobFixture({ id: 'job-1' }))}
      >
        open
      </button>
    </div>
  ),
}))

vi.mock('@/features/jobs/components/schedule-card', () => ({
  ScheduleCard: ({ job, onSelect }: { job: Job; onSelect: (job: Job) => void }) => (
    <button type="button" data-testid="standing-card" onClick={() => onSelect(job)}>
      {job.name}
    </button>
  ),
}))

vi.mock('@/features/jobs/components/schedule-detail', () => ({
  ScheduleDetail: ({
    job,
    open,
    onClose,
  }: {
    job: Job | null
    open: boolean
    onClose: () => void
  }) =>
    open ? (
      <div data-testid="schedule-detail">
        {job?.name}
        <button type="button" data-testid="schedule-detail-close" onClick={onClose}>
          close
        </button>
      </div>
    ) : null,
}))

const row = (overrides: Partial<TaskRunView> = {}): TaskRunView => ({
  id: 'task-1',
  kind: 'document',
  title: 'Aktenvermerk Fluchtwege',
  goal: null,
  status: 'running',
  review: null,
  reviewReason: null,
  filedDocumentId: null,
  conversationId: null,
  runMessageId: null,
  taskId: null,
  trigger: 'delegated',
  requesterUserId: 'user_anna',
  requesterName: 'Anna Berger',
  createdAt: new Date().toISOString(),
  finishedAt: null,
  error: null,
  ...overrides,
})

const jobFixture = (overrides: Partial<Job> = {}): Job => ({
  id: 'job-1',
  projectId: 'proj-1',
  name: 'Wöchentlicher Brandschutz-Scan',
  prompt: 'Prüfe die Brandschutzpunkte.',
  skillName: null,
  output: 'chat',
  dataSources: null,
  grounding: null,
  pinnedAt: null,
  templateId: null,
  enabled: true,
  scheduleCron: '0 6 * * 1',
  scheduleTimezone: 'Europe/Vienna',
  dueAt: null,
  nextRunAt: null,
  lastRunAt: null,
  createdBy: 'user_anna',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  ...overrides,
})

let tasks: TaskRunView[] = []
let jobs: Job[] = []
let taskCalls = 0
let jobCalls = 0
let failNext = false
let failJobsNext = false

beforeEach(async () => {
  tasks = [row()]
  jobs = [jobFixture()]
  taskCalls = 0
  jobCalls = 0
  failNext = false
  failJobsNext = false
  window.history.replaceState(null, '', '/')
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/task-templates')) {
        const { BUILTIN_TEMPLATES } = await import('@/lib/task-templates/catalog')
        return Response.json({ templates: BUILTIN_TEMPLATES })
      }
      if (url.includes('/runs')) {
        taskCalls += 1
        if (failNext) return new Response('nope', { status: 500 })
        return Response.json({ runs: tasks, nextCursor: null })
      }
      return Response.json({})
    })
  )
  vi.spyOn(await import('@/adapters/api/jobs-client'), 'listJobs').mockImplementation(async () => {
    jobCalls += 1
    if (failJobsNext) throw new Error('jobs down')
    return jobs
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
}

async function openAllRuns(): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByTestId('task-board-runs'))
  })
}

function renderPanel(props: Partial<React.ComponentProps<typeof TasksPanel>> = {}) {
  const utils = render(
    <TasksPanel projectId="proj-1" canManageJobs {...props} />
  )
  return { ...utils }
}

describe('loading the lists', () => {
  test('a quiet poll that fails keeps the lists the reader already has', async () => {
    renderPanel()
    await settle()
    await openAllRuns()
    failNext = true
    failJobsNext = true
    await act(async () => {
      vi.advanceTimersByTime(TASKS_POLL_MS + 10)
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(screen.getByText('Aktenvermerk Fluchtwege')).toBeInTheDocument()
    expect(screen.getByText('Wöchentlicher Brandschutz-Scan')).toBeInTheDocument()
    expect(screen.queryByText('The task list could not be loaded')).not.toBeInTheDocument()
  })

  test('a FIRST load that fails reports, because there is nothing else to show', async () => {
    failNext = true
    renderPanel()
    await settle()
    await openAllRuns()
    expect(screen.getByText('The task list could not be loaded')).toBeInTheDocument()
  })
})

describe('the views', () => {
  test('the list is the default view, with the first pinned task open beside it and no feed', async () => {
    jobs = [
      jobFixture({ id: 'job-1', name: 'Wochenbericht' }),
      jobFixture({ id: 'job-2', name: 'Raumliste abgleichen', pinnedAt: new Date().toISOString() }),
    ]
    renderPanel()
    await settle()
    expect(screen.getByTestId('task-board-split')).toBeInTheDocument()
    expect(within(screen.getByTestId('task-pane')).getByText('Raumliste abgleichen')).toBeInTheDocument()
    expect(screen.queryByTestId('task-list')).not.toBeInTheDocument()
    expect(screen.queryByTestId('schedule-timetable')).not.toBeInTheDocument()
  })

  test('every run, chat requests included, is one entry of the list away, as quiet rows', async () => {
    renderPanel()
    await settle()
    await openAllRuns()
    expect(screen.getByTestId('task-list')).toBeInTheDocument()
    expect(screen.queryByTestId('task-card')).not.toBeInTheDocument()
    expect(screen.getAllByTestId('task-row')).toHaveLength(1)
  })

  test('without any task the runs are shown at once', async () => {
    jobs = []
    renderPanel()
    await settle()
    expect(screen.getByTestId('task-list')).toBeInTheDocument()
  })

  test('the toggle switches to the timetable and writes `?view=`', async () => {
    const user = (await import('@testing-library/user-event')).default.setup()
    renderPanel()
    await settle()
    await user.click(screen.getByTestId('tasks-view-timetable'))
    expect(screen.getByTestId('schedule-timetable')).toBeInTheDocument()
    expect(new URL(window.location.href).searchParams.get('view')).toBe('timetable')
  })

  test('`?view=timetable` opens the timetable directly', async () => {
    window.history.replaceState(null, '', '/?view=timetable')
    renderPanel()
    await settle()
    expect(screen.getByTestId('schedule-timetable')).toBeInTheDocument()
  })
})

describe('the run drawer and its deep link', () => {
  test('a `?task=` on the URL opens that task', async () => {
    window.history.replaceState(null, '', '/?task=task-1')
    renderPanel()
    await settle()
    const detail = screen.getByTestId('task-detail')
    expect(detail).toBeInTheDocument()
    expect(within(detail).getByText('Aktenvermerk Fluchtwege')).toBeInTheDocument()
  })

  test('opening a run puts it on the URL, so the view is shareable', async () => {
    renderPanel()
    await settle()
    await openAllRuns()
    await act(async () => {
      fireEvent.click(screen.getByTestId('task-row'))
    })
    expect(new URL(window.location.href).searchParams.get('task')).toBe('task-1')
  })

  test('closing takes it back off', async () => {
    window.history.replaceState(null, '', '/?task=task-1')
    renderPanel()
    await settle()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Close details' }))
    })
    expect(new URL(window.location.href).searchParams.get('task')).toBeNull()
  })

  test('a link naming no row here says "not here", not "deleted"', async () => {
    window.history.replaceState(null, '', '/?task=elsewhere')
    renderPanel()
    await settle()
    expect(screen.getByText(/could not be found here/i)).toBeInTheDocument()
  })
})

describe('the task board and the chosen task', () => {
  test('pinned tasks come first, each list in its own group', async () => {
    jobs = [
      jobFixture({ id: 'job-1', name: 'Wochenbericht' }),
      jobFixture({ id: 'job-2', name: 'Raumliste abgleichen', pinnedAt: new Date().toISOString() }),
    ]
    renderPanel()
    await settle()
    expect(within(screen.getByTestId('task-board-pinned')).getByText('Raumliste abgleichen')).toBeInTheDocument()
    expect(within(screen.getByTestId('task-board-all')).getByText('Wochenbericht')).toBeInTheDocument()
  })

  test('a `?schedule=` on the URL opens that task beside the board, not as a drawer', async () => {
    window.history.replaceState(null, '', '/?schedule=job-1')
    renderPanel()
    await settle()
    expect(within(screen.getByTestId('task-pane')).getByText('Wöchentlicher Brandschutz-Scan')).toBeInTheDocument()
    expect(screen.queryByTestId('schedule-detail')).not.toBeInTheDocument()
  })

  test('choosing a task on the board puts it on the URL', async () => {
    renderPanel()
    await settle()
    await act(async () => {
      fireEvent.click(screen.getAllByTestId('task-board-row')[0])
    })
    expect(new URL(window.location.href).searchParams.get('schedule')).toBe('job-1')
    expect(screen.getByTestId('task-pane')).toBeInTheDocument()
  })

  test('in the timetable a standing task still opens as a drawer', async () => {
    window.history.replaceState(null, '', '/?view=timetable&schedule=job-1')
    renderPanel()
    await settle()
    expect(screen.getByTestId('schedule-detail')).toBeInTheDocument()
  })

  test('opening a standing card in the timetable puts it on the URL', async () => {
    window.history.replaceState(null, '', '/?view=timetable')
    renderPanel()
    await settle()
    await act(async () => {
      fireEvent.click(screen.getAllByTestId('standing-card')[0])
    })
    expect(new URL(window.location.href).searchParams.get('schedule')).toBe('job-1')
  })
})

describe('setting up from a template', () => {
  test('`?template=` opens the builder filled from that template, which keeps its own URL and leads back to Recommended', async () => {
    window.history.replaceState(null, '', '/?template=builtin:compare-files')
    renderPanel()
    await settle()
    await settle()
    const wizard = screen.getByTestId('schedule-wizard')
    expect(wizard).toHaveAttribute('data-template-id', 'builtin:compare-files')
    expect(within(wizard).getByText('Dateien abgleichen')).toBeInTheDocument()
    expect(new URL(window.location.href).searchParams.get('template')).toBe('builtin:compare-files')
    expect(new URL(window.location.href).searchParams.get('schedule')).toBeNull()
    expect(screen.getByTestId('wizard-leave')).toHaveTextContent('Back to Recommended')
  })

  test('saving selects the new task and leaves the template URL', async () => {
    window.history.replaceState(null, '', '/?template=builtin:compare-files')
    renderPanel()
    await settle()
    await settle()
    jobs = [...jobs, jobFixture({ id: 'job-saved', name: 'Neu angelegt', scheduleCron: null })]
    fireEvent.click(screen.getByTestId('wizard-saved'))
    await settle()
    await settle()
    expect(within(screen.getByTestId('task-pane')).getByRole('heading', { level: 2 })).toHaveTextContent('Neu angelegt')
    expect(new URL(window.location.href).searchParams.get('template')).toBeNull()
  })

  test('a reader who may not manage tasks is not sent into the builder', async () => {
    window.history.replaceState(null, '', '/?template=builtin:compare-files')
    renderPanel({ canManageJobs: false })
    await settle()
    await settle()
    expect(screen.queryByTestId('schedule-wizard')).not.toBeInTheDocument()
  })
})

describe('creating a task', () => {
  test('cancelling the wizard returns to the list', async () => {
    const user = (await import('@testing-library/user-event')).default.setup()
    renderPanel()
    await settle()
    await user.click(screen.getByTestId('tasks-new'))
    await user.click(screen.getByTestId('wizard-cancelled'))
    expect(screen.queryByTestId('schedule-wizard')).not.toBeInTheDocument()
    expect(screen.getByTestId('task-board-split')).toBeInTheDocument()
  })
})

describe('delegating', () => {
  test('is disabled — with the composer’s own reason — without `project:chat`', async () => {
    renderPanel({ canChatInProject: false })
    await settle()
    expect(screen.getByTestId('tasks-delegate')).toBeDisabled()
  })
})
