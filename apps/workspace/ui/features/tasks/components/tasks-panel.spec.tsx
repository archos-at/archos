import type { ReactNode } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Job } from '@/adapters/api/jobs-client'
import { toast } from 'sonner'
import { TASKS_POLL_MS, TasksPanel } from './tasks-panel'
import type { TaskRunView } from '../lib/task-view'

const replace = vi.hoisted(() => vi.fn())
const push = vi.hoisted(() => vi.fn())
const carryToChat = vi.hoisted(() => vi.fn())
vi.mock('@/shared/carried-to-chat', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/carried-to-chat')>()),
  carryToChat,
}))
vi.mock('next/navigation', async (importOriginal) => {
  const router = { push, replace, refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }
  return { ...(await importOriginal<typeof import('next/navigation')>()), useRouter: () => router, useSearchParams: () => new URLSearchParams(window.location.search) }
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

const toasted = vi.hoisted(() => vi.fn())
vi.mock('sonner', () => ({ toast: Object.assign(toasted, { success: vi.fn(), error: vi.fn(), warning: vi.fn() }) }))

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
    return jobs.map((job) => {
      const ofJob = tasks.filter((run) => run.taskId === job.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      const lastGroundedRun = ofJob.find((run) => run.grounding)
      return { lastRun: ofJob[0] ?? null, ...(lastGroundedRun && lastGroundedRun !== ofJob[0] ? { lastGroundedRun } : {}), ...job }
    })
  })
})

afterEach(() => {
  replace.mockReset()
  push.mockReset()
  carryToChat.mockReset()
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
  test('while the list is read, the board and the suggestions below it wait in their places', async () => {
    renderPanel()
    expect(screen.getByTestId('task-board-loading')).toBeInTheDocument()
    expect(screen.getByTestId('task-suggestions-loading')).toBeInTheDocument()
    await settle()
    expect(screen.queryByTestId('task-suggestions-loading')).not.toBeInTheDocument()
    expect(screen.getByTestId('task-suggestions')).toBeInTheDocument()
  })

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
    expect(screen.queryByText('The automation list could not be loaded')).not.toBeInTheDocument()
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
    expect(screen.getByText('The automation list could not be loaded')).toBeInTheDocument()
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
    expect(states).toHaveLength(2)
    expect(states[0]).toMatch(/^Failed/)
    expect(states[1]).toMatch(/^Running/)
  })

  test('the board asks for no runs, all runs do', async () => {
    renderPanel()
    await settle()
    const asked = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes('/runs')).length
    expect(asked()).toBe(0)
    await openAllRuns()
    await settle()
    expect(asked()).toBe(1)
    expect(screen.getByText('Aktenvermerk Fluchtwege')).toBeInTheDocument()
  })

  test('an automation on demand is started from its row, one with a schedule is switched', async () => {
    const update = vi.spyOn(await import('@/adapters/api/jobs-client'), 'updateJob').mockImplementation(async (_project, _id, patch) => jobFixture({ id: 'job-1', ...(patch as Partial<Job>) }))
    jobs = [
      jobFixture({ id: 'job-1', name: 'Jede Woche', updatedAt: '2026-12-03T09:00:00.000Z' }),
      jobFixture({ id: 'job-2', name: 'Auf Abruf', scheduleCron: null, updatedAt: '2026-12-01T09:00:00.000Z' }),
    ]
    renderPanel()
    await settle()
    expect(screen.getAllByTestId('task-board-run')).toHaveLength(1)
    const schedule = screen.getByTestId('task-board-toggle')
    expect(schedule).toHaveAttribute('aria-checked', 'true')
    await act(async () => {
      fireEvent.click(schedule)
    })
    expect(update).toHaveBeenCalledWith('proj-1', 'job-1', { enabled: false })
    expect(screen.getByTestId('task-board-toggle')).toHaveAttribute('aria-checked', 'false')
  })

  test('a list asked for before a switch was pressed does not switch it back', async () => {
    vi.spyOn(await import('@/adapters/api/jobs-client'), 'updateJob').mockImplementation(async () => jobFixture({ enabled: false }))
    renderPanel()
    await settle()
    let answer = (_jobs: Job[]) => {}
    vi.mocked((await import('@/adapters/api/jobs-client')).listJobs).mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    fireEvent(window, new Event('focus'))
    await act(async () => {
      fireEvent.click(screen.getByTestId('task-board-toggle'))
    })
    jobs = [jobFixture({ enabled: false })]
    await act(async () => answer([jobFixture({ enabled: true })]))
    await settle()
    expect(screen.getByTestId('task-board-toggle')).toHaveAttribute('aria-checked', 'false')
  })

  test('pausing on the page answers the press before the server does', async () => {
    vi.spyOn(await import('@/adapters/api/jobs-client'), 'updateJob').mockReturnValue(new Promise(() => {}))
    renderPanel()
    await settle()
    await act(async () => void fireEvent.click(screen.getByTestId('task-board-row')))
    fireEvent.click(screen.getByTestId('task-page-toggle-enabled'))
    expect(screen.getByTestId('task-page-toggle-enabled')).toHaveAccessibleName('Resume')
  })

  test('someone who edits but may not schedule starts what is on demand and leaves schedules alone', async () => {
    jobs = [jobFixture({ id: 'job-1' }), jobFixture({ id: 'job-2', scheduleCron: null })]
    renderPanel({ canManageJobs: false, canEdit: true })
    await settle()
    expect(screen.queryByTestId('task-board-toggle')).not.toBeInTheDocument()
    expect(screen.getAllByTestId('task-board-run')).toHaveLength(1)
  })

  test('a second click on the run button starts nothing', async () => {
    const run = vi.spyOn(await import('@/adapters/api/jobs-client'), 'runJob').mockReturnValue(new Promise(() => {}))
    jobs = [jobFixture({ scheduleCron: null })]
    render(<TasksPanel projectId="proj-1" canManageJobs />)
    const button = await screen.findByTestId('task-board-run')
    fireEvent.click(button)
    fireEvent.click(button)
    expect(run).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('task-board-run')).toHaveAttribute('aria-disabled', 'true')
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

  test('without any automation the board says how to start and still suggests some', async () => {
    jobs = []
    renderPanel()
    await settle()
    expect(screen.getByTestId('task-board-empty')).toBeInTheDocument()
    expect(screen.getAllByTestId('task-suggestion')).toHaveLength(3)
  })

  test('an old `?view=timetable` link lands on the list and drops the parameter', async () => {
    window.history.replaceState(null, '', '/?view=timetable')
    renderPanel()
    await settle()
    expect(screen.getByTestId('task-board')).toBeInTheDocument()
    expect(new URL(window.location.href).searchParams.get('view')).toBeNull()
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
  test('pinned automations come first', async () => {
    jobs = [
      jobFixture({ id: 'job-1', name: 'Wochenbericht' }),
      jobFixture({ id: 'job-2', name: 'Raumliste abgleichen', pinnedAt: new Date().toISOString() }),
    ]
    renderPanel()
    await settle()
    expect(screen.getAllByTestId('task-board-row').map((entry) => entry.dataset.taskId)).toEqual(['job-2', 'job-1'])
  })

  const pickDelete = async () => {
    fireEvent.keyDown(screen.getByTestId('task-page-more'), { key: 'Enter' })
    await act(async () => {
      fireEvent.click(screen.getByTestId('task-page-delete'))
    })
  }

  test('starting stands first on the page, and deleting waits in the menu', async () => {
    renderPanel()
    await settle()
    await act(async () => {
      fireEvent.click(screen.getByTestId('task-board-row'))
    })
    expect(within(screen.getByTestId('task-header')).getAllByRole('button')[0]).toBe(screen.getByTestId('task-page-run'))
    expect(screen.queryByTestId('task-page-delete')).not.toBeInTheDocument()
  })

  test('deleting takes the row away at once and is only sent when nobody undoes it', async () => {
    const client = await import('@/adapters/api/jobs-client')
    const deleted = vi.spyOn(client, 'deleteJob').mockResolvedValue(undefined)
    const removeIt = async () => {
      toasted.mockReset()
      await act(async () => {
        fireEvent.click(screen.getByTestId('task-board-row'))
      })
      await pickDelete()
      await act(async () => {
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
      })
      return toasted.mock.calls[0][1] as { action: { onClick: () => void }; onDismiss: () => void }
    }
    renderPanel()
    await settle()
    const first = await removeIt()
    expect(screen.queryByTestId('task-board-row')).not.toBeInTheDocument()
    act(() => {
      first.action.onClick()
      first.onDismiss()
    })
    expect(screen.getByTestId('task-board-row')).toBeInTheDocument()
    expect(deleted).not.toHaveBeenCalled()

    const second = await removeIt()
    await act(async () => second.onDismiss())
    expect(deleted).toHaveBeenCalledWith('proj-1', 'job-1')
  })

  test('deleting is sent when the page is closed before the notice is gone', async () => {
    const client = await import('@/adapters/api/jobs-client')
    const deleted = vi.spyOn(client, 'deleteJob').mockResolvedValue(undefined)
    renderPanel()
    await settle()
    await act(async () => {
      fireEvent.click(screen.getByTestId('task-board-row'))
    })
    await pickDelete()
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
    })
    await act(async () => void window.dispatchEvent(new Event('pagehide')))
    expect(deleted).toHaveBeenCalledExactlyOnceWith('proj-1', 'job-1')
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

  test('an address naming an automation that no longer exists shows the list, not a lasting placeholder', async () => {
    renderPanel()
    await settle()
    await act(async () => {
      window.history.pushState(null, '', '/?schedule=job-gone')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await settle()
    expect(screen.getByTestId('task-board')).toBeInTheDocument()
    expect(toast.error).toHaveBeenCalledWith(expect.any(String), { id: 'task-gone' })
    expect(window.location.search).toBe('')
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

describe('setting one up in the chat', () => {
  test('a new automation, a suggestion and the template each open a new chat with their sentence', async () => {
    renderPanel()
    await settle()
    fireEvent.click(screen.getByTestId('tasks-new'))
    for (const suggestion of screen.getAllByTestId('task-suggestion')) fireEvent.click(suggestion)
    expect(push.mock.calls.map(([href]) => href)).toEqual(Array(4).fill('/app/projects/proj-1/chat?new=1'))
    const messages = carryToChat.mock.calls.map(([carried]) => carried.message as string)
    expect(new Set(messages).size).toBe(4)
    expect(messages[1]).toContain('Plan comparison')
  })

  test('a change is asked for in a new chat that names the automation', async () => {
    window.history.replaceState(null, '', '/?schedule=job-1')
    renderPanel()
    await settle()
    fireEvent.click(screen.getByTestId('task-page-change'))
    expect(carryToChat.mock.calls[0][0].message).toContain('Wöchentlicher Brandschutz-Scan')
  })

  test('a reader is offered neither', async () => {
    renderPanel({ canManageJobs: false })
    await settle()
    expect(screen.queryByTestId('tasks-new')).not.toBeInTheDocument()
    expect(screen.queryByTestId('task-suggestions')).not.toBeInTheDocument()
  })
})
