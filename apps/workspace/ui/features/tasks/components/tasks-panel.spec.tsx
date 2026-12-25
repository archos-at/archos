import type { ReactNode } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Job } from '@/adapters/api/jobs-client'
import { TASKS_POLL_MS, TasksPanel } from './tasks-panel'
import type { TaskRunView } from '../lib/task-view'

const replace = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', async (importOriginal) => {
  const router = { push: vi.fn(), replace, refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }
  return { ...(await importOriginal<typeof import('next/navigation')>()), useRouter: () => router }
})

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
            template: null,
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
  template: null,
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
let failNext = false
let failJobsNext = false

beforeEach(async () => {
  tasks = [row()]
  jobs = [jobFixture()]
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
        if (failNext) return new Response('nope', { status: 500 })
        return Response.json({ runs: tasks, nextCursor: null })
      }
      return Response.json({})
    })
  )
  vi.spyOn(await import('@/adapters/api/jobs-client'), 'listJobs').mockImplementation(async () => {
    if (failJobsNext) throw new Error('jobs down')
    return jobs
  })
})

afterEach(() => {
  replace.mockReset()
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
    expect(screen.queryByText('The task list could not be loaded')).not.toBeInTheDocument()
    await act(async () => {
      fireEvent.click(screen.getByTestId('task-runs-back'))
    })
    expect(screen.getByText('Wöchentlicher Brandschutz-Scan')).toBeInTheDocument()
  })

  test('a FIRST load that fails reports, because there is nothing else to show', async () => {
    failNext = true
    renderPanel()
    await settle()
    await openAllRuns()
    expect(screen.getByText('The task list could not be loaded')).toBeInTheDocument()
  })
})

describe('by keyboard', () => {
  test('a task list that failed to load says so instead of claiming there are none', async () => {
    failJobsNext = true
    render(<TasksPanel projectId="proj-1" canManageJobs />)
    expect(await screen.findByTestId('task-board-failed')).toBeInTheDocument()
    expect(screen.queryByTestId('task-board-empty')).not.toBeInTheDocument()

    failJobsNext = false
    fireEvent.click(within(screen.getByTestId('task-board-failed')).getByRole('button'))
    expect(await screen.findByTestId('task-board-row')).toBeInTheDocument()
  })

  test('opening a task from the list goes on inside the task, not at the top of the page', async () => {
    jobs = [jobFixture({ id: 'job-1', name: 'Wochenbericht' })]
    renderPanel()
    await settle()
    const row = screen.getByText('Wochenbericht').closest<HTMLElement>('button, [role="button"]')!
    row.focus()
    await act(async () => {
      fireEvent.click(row)
    })
    expect(screen.getByTestId('task-page')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Wochenbericht' })).toHaveFocus()
  })
})

describe('the views', () => {
  test('the list is the default view, at full width: no task is open beside it and no feed', async () => {
    jobs = [
      jobFixture({ id: 'job-1', name: 'Wochenbericht' }),
      jobFixture({ id: 'job-2', name: 'Raumliste abgleichen', pinnedAt: new Date().toISOString() }),
    ]
    renderPanel()
    await settle()
    expect(screen.getByTestId('task-board')).toBeInTheDocument()
    expect(screen.queryByTestId('task-page')).not.toBeInTheDocument()
    expect(screen.queryByTestId('task-list')).not.toBeInTheDocument()
  })

  test('each row says how the last run of its task went', async () => {
    jobs = [
      jobFixture({ id: 'job-1', updatedAt: '2026-12-03T09:00:00.000Z' }),
      jobFixture({ id: 'job-2', name: 'Raumliste abgleichen', updatedAt: '2026-12-02T09:00:00.000Z' }),
      jobFixture({ id: 'job-3', name: 'Neu', updatedAt: '2026-12-01T09:00:00.000Z' }),
    ]
    tasks = [
      row({ id: 'run-2', taskId: 'job-1', status: 'failed', createdAt: '2026-12-08T09:00:00.000Z' }),
      row({ id: 'run-1', taskId: 'job-1', status: 'succeeded', createdAt: '2026-12-01T09:00:00.000Z' }),
      row({ id: 'run-3', taskId: 'job-2', status: 'running' }),
    ]
    renderPanel()
    await settle()
    const states = screen.getAllByTestId('task-board-last-run').map((state) => state.textContent)
    expect(states[0]).toMatch(/^Failed · /)
    expect(states[1]).toBe('Running')
    expect(states[2]).toBe('not run yet')
  })

  test('a row runs its task again once it ran, and runs it now before that', async () => {
    jobs = [
      jobFixture({ id: 'job-1', name: 'Gelaufen', updatedAt: '2026-12-03T09:00:00.000Z' }),
      jobFixture({ id: 'job-2', name: 'Neu', updatedAt: '2026-12-01T09:00:00.000Z' }),
    ]
    tasks = [row({ id: 'run-1', taskId: 'job-1', status: 'succeeded' })]
    renderPanel()
    await settle()
    const [ran, fresh] = screen.getAllByTestId('task-board-rerun')
    expect(ran).toHaveAccessibleName('Run again: Gelaufen')
    expect(fresh).toHaveAccessibleName('Run now: Neu')
  })

  test('a second click on the run button starts nothing', async () => {
    const run = vi.spyOn(await import('@/adapters/api/jobs-client'), 'runJob').mockReturnValue(new Promise(() => {}))
    render(<TasksPanel projectId="proj-1" canManageJobs />)
    const button = await screen.findByTestId('task-board-rerun')
    fireEvent.click(button)
    fireEvent.click(button)
    expect(run).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('task-board-rerun')).toHaveAttribute('aria-disabled', 'true')
  })

  test('a link to all runs hydrates against what the server rendered, then goes there', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    container.innerHTML = renderToString(<TasksPanel projectId="proj-1" canManageJobs />)
    window.history.replaceState(null, '', '/?view=runs')
    const recoverable = vi.fn()
    let root: ReturnType<typeof hydrateRoot> | undefined
    await act(async () => {
      root = hydrateRoot(container, <TasksPanel projectId="proj-1" canManageJobs />, {
        onRecoverableError: recoverable,
      })
    })
    expect(recoverable).not.toHaveBeenCalled()
    expect(within(container).getByTestId('task-runs-page')).toBeInTheDocument()
    act(() => root?.unmount())
    container.remove()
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

  test('an old `?view=timetable` link lands on the list and drops the parameter', async () => {
    window.history.replaceState(null, '', '/?view=timetable')
    renderPanel()
    await settle()
    expect(screen.getByTestId('task-board')).toBeInTheDocument()
    expect(new URL(window.location.href).searchParams.get('view')).toBeNull()
  })

  test('Als Nächstes lists the enabled tasks by their next run, soonest first, and opens one', async () => {
    jobs = [
      jobFixture({ id: 'job-1', name: 'Wochenbericht', nextRunAt: '2026-12-18T15:00:00.000Z' }),
      jobFixture({ id: 'job-2', name: 'Plannummern', nextRunAt: '2026-12-14T06:00:00.000Z' }),
      jobFixture({ id: 'job-3', name: 'Abgeschaltet', enabled: false, nextRunAt: '2026-12-13T06:00:00.000Z' }),
      jobFixture({ id: 'job-4', name: 'Nur manuell', scheduleCron: null }),
    ]
    renderPanel()
    await settle()
    const rows = within(screen.getByTestId('task-board-upcoming')).getAllByTestId('task-board-upcoming-row')
    expect(rows.map((row) => row.textContent)).toEqual([expect.stringContaining('Plannummern'), expect.stringContaining('Wochenbericht')])
    await act(async () => {
      fireEvent.click(rows[1])
    })
    expect(new URL(window.location.href).searchParams.get('schedule')).toBe('job-1')
  })
})

describe('a run and its deep link', () => {
  test('a `?task=` on the URL goes on to the chat of that run', async () => {
    tasks = [row({ id: 'run-9', taskId: 'job-1', conversationId: 's_run_9' })]
    window.history.replaceState(null, '', '/?task=run-9')
    renderPanel()
    await settle()
    expect(replace).toHaveBeenCalledWith('/app/projects/proj-1/chat?session=s_run_9')
  })

  test('a run without a chat leads to its task instead', async () => {
    tasks = [row({ id: 'run-9', taskId: 'job-1', status: 'skipped', conversationId: null })]
    window.history.replaceState(null, '', '/?task=run-9')
    renderPanel()
    await settle()
    expect(replace).not.toHaveBeenCalled()
    expect(within(screen.getByTestId('task-page')).getByRole('heading', { level: 2 })).toHaveTextContent('Wöchentlicher Brandschutz-Scan')
    expect(new URL(window.location.href).searchParams.get('schedule')).toBe('job-1')
  })

  test('a link naming no row here says so, and leads back to every run', async () => {
    window.history.replaceState(null, '', '/?task=elsewhere')
    renderPanel()
    await settle()
    expect(screen.getByText(/could not be found here/i)).toBeInTheDocument()
    await act(async () => {
      fireEvent.click(screen.getByTestId('run-link-back'))
    })
    expect(screen.getByTestId('task-list')).toBeInTheDocument()
  })

  test('saving a run as a task fills the builder with its request', async () => {
    tasks = [row({ goal: 'Fasse die Fluchtweglängen zusammen' })]
    renderPanel()
    await settle()
    await openAllRuns()
    await act(async () => {
      fireEvent.click(screen.getByTestId('task-row-promote'))
    })
    expect(screen.getByTestId('schedule-wizard')).toHaveTextContent('Aktenvermerk Fluchtwege')
  })
})

describe('the task board and the page of a task', () => {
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

  test('a `?schedule=` on the URL opens that task as a page in place of the list', async () => {
    window.history.replaceState(null, '', '/?schedule=job-1')
    renderPanel()
    await settle()
    expect(within(screen.getByTestId('task-page')).getByText('Wöchentlicher Brandschutz-Scan')).toBeInTheDocument()
    expect(screen.queryByTestId('task-board')).not.toBeInTheDocument()
  })

  test('choosing a task opens its page on a URL of its own, and the page leads back to the list', async () => {
    renderPanel()
    await settle()
    const entries = window.history.length
    await act(async () => {
      fireEvent.click(screen.getAllByTestId('task-board-row')[0])
    })
    expect(new URL(window.location.href).searchParams.get('schedule')).toBe('job-1')
    expect(window.history.length).toBe(entries + 1)
    expect(screen.getByTestId('task-page')).toBeInTheDocument()
    await act(async () => {
      fireEvent.click(screen.getByTestId('task-page-back'))
    })
    expect(new URL(window.location.href).searchParams.get('schedule')).toBeNull()
    expect(screen.getByTestId('task-board')).toBeInTheDocument()
  })

  test('the browser going back from a task returns to the list', async () => {
    renderPanel()
    await settle()
    await act(async () => {
      fireEvent.click(screen.getAllByTestId('task-board-row')[0])
    })
    await act(async () => {
      window.history.replaceState(null, '', '/')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    expect(screen.getByTestId('task-board')).toBeInTheDocument()
    expect(screen.queryByTestId('task-page')).not.toBeInTheDocument()
  })
})

describe('setting up from a template', () => {
  test('`?template=` opens the builder filled from that template, which keeps its own URL and leads back to Recommended', async () => {
    window.history.replaceState(null, '', '/?template=builtin:compare-files')
    renderPanel()
    const wizard = await screen.findByTestId('schedule-wizard')
    expect(wizard).toHaveAttribute('data-template-id', 'builtin:compare-files')
    expect(within(wizard).getByText('Dateien abgleichen')).toBeInTheDocument()
    expect(new URL(window.location.href).searchParams.get('template')).toBe('builtin:compare-files')
    expect(new URL(window.location.href).searchParams.get('schedule')).toBeNull()
    expect(screen.getByTestId('wizard-leave')).toHaveTextContent('Back to Recommended')
  })

  test('saving selects the new task and leaves the template URL', async () => {
    window.history.replaceState(null, '', '/?template=builtin:compare-files')
    renderPanel()
    await screen.findByTestId('wizard-saved')
    jobs = [...jobs, jobFixture({ id: 'job-saved', name: 'Neu angelegt', scheduleCron: null })]
    fireEvent.click(screen.getByTestId('wizard-saved'))
    await settle()
    await settle()
    expect(within(screen.getByTestId('task-page')).getByRole('heading', { level: 2 })).toHaveTextContent('Neu angelegt')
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
    expect(screen.getByTestId('task-board')).toBeInTheDocument()
  })
})
