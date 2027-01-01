import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@/test-utils'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { TaskRunView, TaskView } from '@/lib/tasks/task-wire'
import { SCHEDULE_SKIPPED_BECAUSE } from '@/lib/projects/project-status'
import type { GroundingSnapshot, TaskGroundingView } from '@/lib/tasks/grounding'

const listJobRuns = vi.fn()
const runJob = vi.fn()
const stopRun = vi.fn()
vi.mock('@/adapters/api/jobs-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/adapters/api/jobs-client')>()),
  listJobRuns: (...args: unknown[]) => listJobRuns(...args),
  runJob: (...args: unknown[]) => runJob(...args),
  stopRun: (...args: unknown[]) => stopRun(...args),
}))

const { TaskPage } = await import('./task-page')
const { RunDot } = await import('./run-state')

const back = vi.fn()

const DOC_A = '00000000-0000-4000-8000-00000000000a'
const DOC_B = '00000000-0000-4000-8000-00000000000b'

const version = (versionId: string, versionLabel: string) => ({
  versionId,
  versionNumber: 4,
  versionLabel,
  versionAt: '2026-12-01T08:00:00.000Z',
})

const now: TaskGroundingView = {
  documents: [
    { documentId: DOC_A, name: 'B_GR_EG', current: version('va2', 'Index E') },
    { documentId: DOC_B, name: 'Raumliste', current: version('vb1', 'V3') },
  ],
  guidelines: [],
}

const read = (pinnedFrom: GroundingSnapshot['pinnedFrom'] = null): GroundingSnapshot => ({
  documents: [
    { documentId: DOC_A, name: 'B_GR_EG', ...version('va1', 'Index D') },
    { documentId: DOC_B, name: 'Raumliste', ...version('vb1', 'V3') },
  ],
  guidelines: [],
  pinnedFrom,
})

const run = (overrides: Partial<TaskRunView> = {}): TaskRunView =>
  ({
    id: 'r1',
    taskId: 't1',
    kind: 'document',
    title: 'Grundrisse abgleichen',
    goal: null,
    status: 'succeeded',
    review: null,
    reviewReason: null,
    filedDocumentId: null,
    conversationId: null,
    runMessageId: null,
    trigger: 'manual',
    requesterUserId: 'u1',
    requesterName: 'T. Baumeister',
    createdAt: '2026-12-01T09:00:00.000Z',
    finishedAt: '2026-12-01T09:05:00.000Z',
    error: null,
    grounding: read(),
    ...overrides,
  }) as TaskRunView

const task: TaskView = {
  id: 't1',
  projectId: 'p1',
  name: 'Grundrisse abgleichen',
  prompt: 'Vergleiche.',
  skillName: null,
  output: 'chat',
  dataSources: null,
  grounding: now,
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
}

const runPage = (runs: TaskRunView[], nextCursor: string | null = null) => ({ runs, nextCursor })

async function renderPage(runs: TaskRunView[], shown: TaskView = task, nextCursor: string | null = null) {
  listJobRuns.mockResolvedValue(runPage(runs, nextCursor))
  render(
    <TaskPage
      projectId="p1"
      task={shown}
      lastRun={runs[0] ?? null}
      lastGroundedRun={null}
      canManage
      canPin
      onChanged={() => {}}
      onToggle={() => {}}
      onDelete={() => {}}
      onChangeInChat={() => {}}
      onEdit={() => {}}
      onRan={() => {}}
      onBack={back}
    />,
  )
  await act(async () => {
    await Promise.resolve()
  })
}

beforeEach(() => {
  listJobRuns.mockReset()
  runJob.mockReset()
  stopRun.mockReset().mockResolvedValue(undefined)
  back.mockReset()
})

describe('stopping a run', () => {
  const stop = () => screen.queryByTestId('run-ledger-stop')

  test('repeating a run is offered only once its stop has left', async () => {
    await renderPage([run({ status: 'running', finishedAt: null })])
    listJobRuns.mockResolvedValue(runPage([run({ status: 'interrupted' })]))
    await act(async () => fireEvent.click(stop()!))
    await waitFor(() => expect(stop()).not.toBeInTheDocument())
    expect(await screen.findByTestId('run-ledger-repeat')).toBeVisible()
    expect(screen.getByTestId('run-ledger-verdict')).not.toHaveClass('@max-md/runs:sr-only')
  })

  test('the dot of a run that ended is an element of its own, so it can fade in', () => {
    const { container, rerender } = render(<RunDot run={run({ status: 'running' })} />)
    const working = container.firstElementChild
    rerender(<RunDot run={run()} />)
    expect(screen.getByTestId('run-dot')).not.toBe(working)
  })

  test('is offered while it runs, and asks once however often it is pressed', async () => {
    await renderPage([run({ status: 'running' }), run({ id: 'r0' })])
    expect(screen.getAllByTestId('run-ledger-stop')).toHaveLength(1)
    listJobRuns.mockResolvedValue(runPage([run({ status: 'interrupted' }), run({ id: 'r0' })]))
    fireEvent.click(stop()!)
    fireEvent.click(stop()!)
    await waitFor(() => expect(stop()).not.toBeInTheDocument())
    expect(stopRun.mock.calls).toEqual([['p1', 'r1']])
  })

  test('can be tried again after it failed', async () => {
    stopRun.mockRejectedValueOnce(new Error('away'))
    await renderPage([run({ status: 'queued' })])
    await act(async () => fireEvent.click(stop()!))
    await act(async () => fireEvent.click(stop()!))
    expect(stopRun).toHaveBeenCalledTimes(2)
  })
})

describe('a file with a newer version since the last run', () => {
  test('the task says how many, and marks the file in its basis', async () => {
    await renderPage([run()])
    expect(screen.getByTestId('task-basis-newer')).toHaveTextContent('1 file has a newer version since the last run')
    const [marked, same] = screen.getAllByTestId('task-basis-file')
    expect(marked).toHaveTextContent('B_GR_EG· Index D· newer: Index E')
    expect(same).toHaveTextContent('Raumliste· V3')
    expect(within(same).queryByTestId('task-basis-newer-mark')).toBeNull()
  })

  test('the run lists the version it read, and what is newer now', async () => {
    await renderPage([run()])
    expect(screen.queryByTestId('run-ledger-files')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('run-ledger-files-toggle'))
    const [a, b] = screen.getAllByTestId('run-ledger-file')
    expect(a).toHaveTextContent('B_GR_EG · Index D · newer: Index E')
    expect(b).toHaveTextContent('Raumliste · V3')
    expect(within(b).queryByTestId('run-ledger-file-newer')).toBeNull()
    fireEvent.click(screen.getByTestId('run-ledger-files-toggle'))
    expect(screen.queryByTestId('run-ledger-files')).not.toBeInTheDocument()
  })

  test('a run can be repeated on the versions it read', async () => {
    await renderPage([run()])
    fireEvent.click(screen.getByTestId('run-ledger-repeat'))
    expect(runJob).toHaveBeenCalledWith('p1', 't1', { mode: 'exact', fromRunId: 'r1' })
  })
})

test('a run on earlier versions names one date, the one of the versions it read, and a neutral change', async () => {
  await renderPage([
    run({ id: 'r2', createdAt: '2026-12-08T09:00:00.000Z', grounding: read({ runId: 'r1', runAt: '2026-11-28T09:00:00.000Z' }) }),
  ])
  const row = screen.getByTestId('run-ledger-row')
  expect(within(row).getByTestId('run-ledger-basis')).toHaveTextContent(/versions of 28 Nov/)
  expect(within(row).getByTestId('run-ledger-basis')).not.toHaveTextContent(/08 Dec|8 Dec/)
  expect(within(row).getByText(/^\d+ files?$/)).toHaveClass('@md/runs:hidden')
  fireEvent.click(within(row).getByTestId('run-ledger-files-toggle'))
  const change = within(row).getByTestId('run-ledger-change')
  expect(change.className).not.toMatch(/error|destructive|warning/)
})

describe('a click on a run', () => {
  const inChat = run({ conversationId: 's_run_1', runMessageId: 'm-1' })

  test('opens the chat of the run', async () => {
    await renderPage([inChat])
    expect(screen.getByRole('link', { name: /Open the chat of the run/ })).toHaveAttribute(
      'href',
      '/app/projects/p1/chat?session=s_run_1&run=r1#message-m-1',
    )
    expect(screen.queryByTestId('run-ledger-problem')).toBeNull()
  })

  test('leaves the files of the run a control of their own', async () => {
    await renderPage([inChat])
    const toggle = screen.getByTestId('run-ledger-files-toggle')
    expect(toggle.closest('a')).toBeNull()
    fireEvent.click(toggle)
    expect(screen.getByTestId('run-ledger-files')).toBeInTheDocument()
  })

  test('is not offered on a run that never got a chat, which says why in its row', async () => {
    await renderPage([run({ status: 'skipped', error: SCHEDULE_SKIPPED_BECAUSE.paused, grounding: null })])
    const row = screen.getByTestId('run-ledger-row')
    expect(within(row).queryByRole('link')).toBeNull()
    expect(within(row).getByTestId('run-ledger-problem')).toHaveTextContent('The project was paused, so the automation did not run.')
  })
})

describe('a history longer than one page', () => {
  const many = Array.from({ length: 30 }, (_, index) => run({ id: `r${index}`, createdAt: new Date(Date.UTC(2026, 10, 30 - index)).toISOString() }))

  const server = (runs: () => TaskRunView[]) =>
    listJobRuns.mockImplementation(async (_project: string, _task: string, { limit, cursor }: { limit: number; cursor?: string }) => {
      const from = Number(cursor ?? 0)
      const to = from + Math.min(limit, 7)
      return runPage(runs().slice(from, to), to < runs().length ? String(to) : null)
    })
  const show = () =>
    render(<TaskPage projectId="p1" task={task} lastRun={null} lastGroundedRun={null} canManage canPin onChanged={() => {}} onToggle={() => {}} onDelete={() => {}} onChangeInChat={() => {}} onEdit={() => {}} onRan={() => {}} onBack={back} />)

  test('older runs come when asked for, until none are left', async () => {
    server(() => many)
    show()
    fireEvent.click(await screen.findByTestId('run-ledger-older'))
    await waitFor(() => expect(screen.getAllByTestId('run-ledger-row')).toHaveLength(30))
    expect(screen.queryByTestId('run-ledger-older')).toBeNull()
  })

  test('a history that cannot be read leaves the rows shown and can be asked for again', async () => {
    server(() => many)
    show()
    const older = await screen.findByTestId('run-ledger-older')
    listJobRuns.mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(older)
    await act(async () => undefined)
    expect(screen.getAllByTestId('run-ledger-row')).toHaveLength(20)
    fireEvent.click(screen.getByTestId('run-ledger-older'))
    await waitFor(() => expect(screen.getAllByTestId('run-ledger-row')).toHaveLength(30))
  })

  test('a refresh after many new runs leaves no gap and no run that seems to be working still', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      let runs = [run({ id: 'old', status: 'running', createdAt: '2026-10-02T09:00:00.000Z' }), run({ id: 'first', createdAt: '2026-10-01T09:00:00.000Z' })]
      server(() => runs)
      show()
      expect(await screen.findAllByTestId('run-ledger-row')).toHaveLength(2)
      runs = [...many, { ...runs[0], status: 'succeeded' }, runs[1]]
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_100)
      })
      expect(screen.getAllByTestId('run-ledger-row')).toHaveLength(20)
      fireEvent.click(screen.getByTestId('run-ledger-older'))
      await act(async () => {
        await vi.advanceTimersByTimeAsync(100)
      })
      const rows = screen.getAllByTestId('run-ledger-row')
      expect(rows).toHaveLength(32)
      expect(rows.every((row) => row.getAttribute('data-status') === 'succeeded')).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })
})

test('a paused automation can still be run by hand', async () => {
  await renderPage([], { ...task, scheduleCron: '0 8 * * 2', enabled: false })
  expect(screen.getByTestId('task-page-run')).toBeEnabled()
  expect(screen.getByTestId('task-page-toggle-enabled')).toHaveTextContent('Resume')
})

describe('a file of the basis the reader may not open', () => {
  test('the task and the run say it is part of the basis, without naming it', async () => {
    const onlyHidden = { documents: [], guidelines: [], pinnedFrom: null, hiddenDocuments: 1 }
    await renderPage([run({ grounding: onlyHidden })])
    fireEvent.click(screen.getByTestId('run-ledger-files-toggle'))
    const lines = screen.getAllByTestId('basis-hidden')
    expect(lines.length).toBeGreaterThan(0)
    for (const line of lines) expect(line).toHaveTextContent('The basis includes a file you may not open.')
  })

  test('the task counts it beside the files the reader can open', async () => {
    await renderPage([], { ...task, grounding: { ...now, hiddenDocuments: 2 } })
    expect(screen.getAllByTestId('task-basis-file')).toHaveLength(2)
    expect(screen.getByTestId('basis-hidden')).toHaveTextContent('The basis includes 2 files you may not open.')
  })
})

describe('a run the schedule recorded without reading anything', () => {
  const skipped = run({ id: 'r3', status: 'skipped', createdAt: '2026-12-08T09:00:00.000Z', grounding: null })
  const before = run({ id: 'r0', createdAt: '2026-11-20T09:00:00.000Z' })

  test('hides no newer version', async () => {
    await renderPage([skipped, run(), before])
    expect(screen.getByTestId('task-basis-newer')).toHaveTextContent('1 file has a newer version')
  })

  test('does not make the run after it a first run', async () => {
    const after = run({ id: 'r4', createdAt: '2026-12-09T09:00:00.000Z' })
    await renderPage([after, skipped, before])
    fireEvent.click(screen.getAllByTestId('run-ledger-files-toggle')[0])
    expect(screen.getAllByTestId('run-ledger-change')[0]).not.toHaveTextContent('first run')
  })

  test('the oldest row shown of a longer history does not claim to be the first', async () => {
    const many = Array.from({ length: 21 }, (_, index) =>
      run({ id: `m${index}`, grounding: index === 20 ? null : read() }),
    )
    await renderPage(many, task, 'next')
    const toggles = screen.getAllByTestId('run-ledger-files-toggle')
    expect(toggles).toHaveLength(20)
    fireEvent.click(toggles[19])
    expect(screen.getByTestId('run-ledger-change')).not.toHaveTextContent('first run')
  })
})

test('a run that just started shows its next state within seconds, an old one is asked for less often', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    const stateAfter = async (ageMs: number, waitMs: number) => {
      const started = run({ status: 'queued', createdAt: new Date(Date.now() - ageMs).toISOString() })
      await renderPage([started])
      listJobRuns.mockResolvedValue(runPage([{ ...started, status: 'running' }]))
      await act(async () => {
        await vi.advanceTimersByTimeAsync(waitMs)
      })
      const state = screen.getByTestId('run-ledger-row').getAttribute('data-status')
      cleanup()
      return state
    }
    expect(await stateAfter(1_000, 3_000)).toBe('running')
    expect(await stateAfter(300_000, 3_000)).toBe('queued')
  } finally {
    vi.useRealTimers()
  }
})

test('one failed poll does not end the polling of an active run', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    await renderPage([run({ status: 'running' })])
    listJobRuns.mockRejectedValueOnce(new Error('offline'))
    listJobRuns.mockResolvedValue(runPage([run()]))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_100)
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_100)
    })
    expect(screen.getByTestId('run-ledger-row')).toHaveAttribute('data-status', 'succeeded')
  } finally {
    vi.useRealTimers()
  }
})

test('a run started elsewhere reaches the open page', async () => {
  listJobRuns.mockResolvedValue(runPage([run()]))
  const page = (lastRun: TaskRunView) => (
    <TaskPage
      projectId="p1"
      task={task}
      lastRun={lastRun}
      lastGroundedRun={null}
      canManage
      canPin
      onChanged={() => {}}
      onToggle={() => {}}
      onDelete={() => {}}
      onChangeInChat={() => {}}
      onEdit={() => {}}
      onRan={() => {}}
      onBack={back}
    />
  )
  const view = render(page(run()))
  await act(async () => {
    await Promise.resolve()
  })
  const next = run({ id: 'r9', createdAt: '2026-12-09T09:00:00.000Z' })
  listJobRuns.mockResolvedValue(runPage([next, run()]))
  view.rerender(page(next))
  await act(async () => {
    await Promise.resolve()
  })
  expect(screen.getAllByTestId('run-ledger-row')).toHaveLength(2)
})

describe('the run list holds its place', () => {
  const listed = () =>
    render(
      <TaskPage
        projectId="p1"
        task={task}
        lastRun={null}
        lastGroundedRun={null}
        canManage
        canPin
        onChanged={() => {}}
      onToggle={() => {}}
        onDelete={() => {}}
        onChangeInChat={() => {}}
        onEdit={() => {}}
        onRan={() => {}}
        onBack={back}
      />,
    )

  test('a task that never ran waits in the room of its one line, not in rows', () => {
    listJobRuns.mockReturnValue(new Promise(() => {}))
    listed()
    const region = screen.getByRole('region', { name: 'Runs' })
    expect(within(region).getByText(/not run yet/i)).toHaveClass('invisible')
    expect(region.querySelector('[data-slot="skeleton"]')).toBeNull()
  })

  test('a run started here reloads the list without taking its rows away', async () => {
    runJob.mockResolvedValue({ status: 'queued' })
    await renderPage([run()])
    listJobRuns.mockReturnValue(new Promise(() => {}))
    await act(async () => {
      fireEvent.click(screen.getByTestId('task-page-run'))
    })
    expect(listJobRuns).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId('run-ledger-row')).toBeInTheDocument()
  })
})
