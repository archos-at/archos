import { act, fireEvent, render, screen, within } from '@/test-utils'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { TaskRunView, TaskView } from '@/lib/tasks/task-wire'
import type { GroundingSnapshot, TaskGroundingView } from '@/lib/tasks/grounding'

const listJobRuns = vi.fn()
const runJob = vi.fn()
vi.mock('@/adapters/api/jobs-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/adapters/api/jobs-client')>()),
  listJobRuns: (...args: unknown[]) => listJobRuns(...args),
  runJob: (...args: unknown[]) => runJob(...args),
}))

const { TaskPage } = await import('./task-page')

const pickRun = vi.fn()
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

async function renderPage(runs: TaskRunView[], pickedRunId: string | null = null, shown: TaskView = task) {
  listJobRuns.mockResolvedValue(runs)
  render(
    <TaskPage
      projectId="p1"
      task={shown}
      lastRun={runs[0] ?? null}
      lastGroundedRun={null}
      pickedRunId={pickedRunId}
      pickedRun={null}
      canManage
      onChanged={() => {}}
      onDeleted={() => {}}
      onEdit={() => {}}
      onRan={() => {}}
      onPickRun={pickRun}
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
  pickRun.mockReset()
  back.mockReset()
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

  test('repeating on the earlier versions stays possible, and says how many files stay older', async () => {
    await renderPage([run()])
    fireEvent.pointerDown(screen.getByTestId('task-page-rerun-options'), { button: 0, ctrlKey: false, pointerType: 'mouse' })
    const exact = await screen.findByTestId('rerun-exact')
    expect(exact).not.toHaveAttribute('data-disabled')
    expect(exact).toHaveTextContent('1 file deliberately stays on its older version')
    expect(screen.getByTestId('rerun-latest')).toHaveTextContent('Default')
    fireEvent.click(exact)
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
  const change = within(row).getByTestId('run-ledger-change')
  expect(change).toHaveTextContent('on earlier versions')
  expect(change.className).not.toMatch(/error|destructive|warning/)
})

describe('the result of a run', () => {
  const older = run({ id: 'r0', createdAt: '2026-11-20T09:00:00.000Z' })

  test('the latest one stands on the page without a click', async () => {
    await renderPage([run(), older])
    const result = screen.getByTestId('run-result')
    expect(result).toHaveAttribute('data-run-id', 'r1')
    expect(result).toHaveTextContent('Latest result')
    expect(screen.queryByTestId('run-result-latest')).toBeNull()
    expect(screen.getAllByTestId('run-ledger-row')[0]).toHaveAttribute('aria-current', 'true')
  })

  test('clicking an earlier run asks for its result, and its files toggle does not', async () => {
    await renderPage([run(), older])
    const [, earlier] = screen.getAllByTestId('run-ledger-row')
    fireEvent.click(earlier)
    expect(pickRun).toHaveBeenCalledWith(expect.objectContaining({ id: 'r0' }))
    fireEvent.click(within(earlier).getByTestId('run-ledger-files-toggle'))
    expect(pickRun).toHaveBeenCalledTimes(1)
  })

  test('an earlier run that was picked is shown in the same place, with the way back to the latest', async () => {
    await renderPage([run(), older], 'r0')
    expect(screen.getByTestId('run-result')).toHaveAttribute('data-run-id', 'r0')
    expect(screen.getAllByTestId('run-ledger-row')[1]).toHaveAttribute('aria-current', 'true')
    fireEvent.click(screen.getByTestId('run-result-latest'))
    expect(pickRun).toHaveBeenCalledWith(null)
  })

  test('clicking the latest run clears the pick', async () => {
    await renderPage([run(), older], 'r0')
    fireEvent.click(screen.getAllByTestId('run-ledger-row')[0])
    expect(pickRun).toHaveBeenCalledWith(null)
  })

  test('while a new run works, the previous result stays and the new run is one click away', async () => {
    const working = run({ id: 'r2', status: 'running', finishedAt: null, createdAt: '2026-12-02T09:00:00.000Z' })
    await renderPage([working, run()])
    expect(screen.getByTestId('run-result')).toHaveAttribute('data-run-id', 'r1')
    expect(screen.getByTestId('run-result')).toHaveTextContent('Latest result')
    fireEvent.click(screen.getByTestId('task-page-running-follow'))
    expect(pickRun).toHaveBeenCalledWith(expect.objectContaining({ id: 'r2' }))
  })

  test('a task that has not run says so where the result will stand', async () => {
    await renderPage([])
    expect(screen.getByTestId('run-result-none')).toHaveTextContent('the task has not run')
  })
})

describe('the run action', () => {
  test('a task that never ran is run now, and the runs say nothing about running again', async () => {
    await renderPage([])
    expect(screen.getByTestId('task-page-rerun-latest')).toHaveTextContent(/^Run now$/)
    expect(screen.queryByTestId('task-page-rerun-options')).toBeNull()
    expect(screen.getByTestId('task-page')).not.toHaveTextContent(/again|repeat/i)
  })

  test('a task that ran is run again, and the runs hint names the action each run offers', async () => {
    await renderPage([run()])
    expect(screen.getByTestId('task-page-rerun-latest')).toHaveTextContent(/^Run again$/)
    const action = screen.getByTestId('run-ledger-repeat').getAttribute('title')
    expect(action).toBeTruthy()
    expect(screen.getByTestId('task-page-runs-hint')).toHaveTextContent(`“${action}”`)
  })
})

describe('a file of the basis the reader may not open', () => {
  test('the task and the run say it is part of the basis, without naming it', async () => {
    const onlyHidden = { documents: [], guidelines: [], pinnedFrom: null, hiddenDocuments: 1 }
    await renderPage([run({ grounding: onlyHidden })], 'r1')
    const lines = screen.getAllByTestId('basis-hidden')
    expect(lines.length).toBeGreaterThan(0)
    for (const line of lines) expect(line).toHaveTextContent('The basis includes a file you may not open.')
  })

  test('the task counts it beside the files the reader can open', async () => {
    await renderPage([], null, { ...task, grounding: { ...now, hiddenDocuments: 2 } })
    expect(screen.getAllByTestId('task-basis-file')).toHaveLength(2)
    expect(screen.getByTestId('basis-hidden')).toHaveTextContent('The basis includes 2 files you may not open.')
  })
})

describe('a run the schedule recorded without reading anything', () => {
  const skipped = run({ id: 'r3', status: 'skipped', createdAt: '2026-12-08T09:00:00.000Z', grounding: null })
  const before = run({ id: 'r0', createdAt: '2026-11-20T09:00:00.000Z' })

  test('hides no newer version and keeps the rerun on the earlier ones', async () => {
    await renderPage([skipped, run(), before])
    expect(screen.getByTestId('task-basis-newer')).toHaveTextContent('1 file has a newer version')
    fireEvent.pointerDown(screen.getByTestId('task-page-rerun-options'), { button: 0, ctrlKey: false, pointerType: 'mouse' })
    const exact = await screen.findByTestId('rerun-exact')
    expect(exact).not.toHaveAttribute('data-disabled')
    fireEvent.click(exact)
    expect(runJob).toHaveBeenCalledWith('p1', 't1', { mode: 'exact', fromRunId: 'r1' })
  })

  test('does not make the run after it a first run', async () => {
    const after = run({ id: 'r4', createdAt: '2026-12-09T09:00:00.000Z' })
    await renderPage([after, skipped, before])
    expect(screen.getAllByTestId('run-ledger-change')[0]).not.toHaveTextContent('first run')
  })

  test('the oldest row shown of a longer history does not claim to be the first', async () => {
    const many = Array.from({ length: 21 }, (_, index) =>
      run({ id: `m${index}`, grounding: index === 20 ? null : read() }),
    )
    await renderPage(many)
    const rows = screen.getAllByTestId('run-ledger-change')
    expect(rows).toHaveLength(20)
    expect(rows[19]).not.toHaveTextContent('first run')
  })
})

test('one failed poll does not end the polling of an active run', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    await renderPage([run({ status: 'running' })])
    listJobRuns.mockRejectedValueOnce(new Error('offline'))
    listJobRuns.mockResolvedValue([run()])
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
  listJobRuns.mockResolvedValue([run()])
  const page = (lastRun: TaskRunView) => (
    <TaskPage
      projectId="p1"
      task={task}
      lastRun={lastRun}
      lastGroundedRun={null}
      pickedRunId={null}
      pickedRun={null}
      canManage
      onChanged={() => {}}
      onDeleted={() => {}}
      onEdit={() => {}}
      onRan={() => {}}
      onPickRun={pickRun}
      onBack={back}
    />
  )
  const view = render(page(run()))
  await act(async () => {
    await Promise.resolve()
  })
  const next = run({ id: 'r9', createdAt: '2026-12-09T09:00:00.000Z' })
  listJobRuns.mockResolvedValue([next, run()])
  view.rerender(page(next))
  await act(async () => {
    await Promise.resolve()
  })
  expect(screen.getByTestId('run-result')).toHaveAttribute('data-run-id', 'r9')
})
