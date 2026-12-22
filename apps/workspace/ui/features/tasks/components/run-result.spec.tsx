import { render, screen, within } from '@/test-utils'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { RUN_DONE } from '@/app/dev/_fixtures/run-ledgers'
import { RunResult } from './run-result'
import type { TaskRunView } from '../lib/task-view'

const fetchRunView = vi.hoisted(() => vi.fn())
vi.mock('@/lib/runs/run-view-client', () => ({
  fetchRunView,
  RunViewError: class RunViewError extends Error {},
}))

const view = (report: { text: string | null; truncated?: boolean } | null = { text: '**3 deviations** in the room list.' }) => ({
  runId: 'run-1',
  taskId: 't1',
  conversationId: 'conv-1',
  messageId: 'msg-1',
  status: 'succeeded',
  ledger: RUN_DONE,
  ...(report ? { report: { text: report.text, truncated: report.truncated ?? false, filedDocumentId: null } } : {}),
})

beforeEach(() => {
  fetchRunView.mockReset()
  fetchRunView.mockResolvedValue(view())
})

const run = (overrides: Partial<TaskRunView> = {}): TaskRunView => ({
  id: 'run-1',
  kind: 'chat',
  title: 'Raumliste abgleichen',
  goal: null,
  status: 'succeeded',
  review: null,
  reviewReason: null,
  filedDocumentId: null,
  conversationId: 'conv-1',
  runMessageId: 'msg-1',
  taskId: 't1',
  trigger: 'manual',
  requesterUserId: 'user_anna',
  requesterName: 'Anna Berger',
  createdAt: '2026-12-01T09:00:00.000Z',
  finishedAt: '2026-12-01T09:05:00.000Z',
  error: null,
  ...overrides,
})

function result(props: Partial<React.ComponentProps<typeof RunResult>> = {}) {
  return render(<RunResult projectId="p1" run={run()} label="Latest result" {...props} />)
}

describe('the result is read in place', () => {
  test('the report of the run stands on the page, with its state and who started it', async () => {
    result()
    const report = await screen.findByTestId('run-result-report')
    expect(report).toHaveTextContent('3 deviations in the room list.')
    expect(fetchRunView).toHaveBeenCalledWith('p1', 'run-1')
    expect(screen.getByTestId('run-result-state')).toHaveTextContent('Done')
    expect(screen.getByTestId('run-result')).toHaveTextContent('Anna Berger')
  })

  test('the account of the work sits under the report, as the run block', async () => {
    result()
    expect(await screen.findByTestId('run-stand')).toBeInTheDocument()
  })

  test('the run block points up to the report rather than into a thread', async () => {
    const unfiled = { ...RUN_DONE, result: RUN_DONE.result ? { ...RUN_DONE.result, fileId: undefined } : RUN_DONE.result }
    fetchRunView.mockResolvedValue({ ...view(), ledger: unfiled })
    result()
    expect(await screen.findByTestId('run-stand')).toHaveTextContent('the report is above')
    expect(screen.getByTestId('run-stand')).not.toHaveTextContent('in the thread')
  })

  test('a report cut at the limit says where the rest is', async () => {
    fetchRunView.mockResolvedValue(view({ text: 'A long report', truncated: true }))
    result()
    expect(await screen.findByTestId('run-result-report')).toHaveTextContent('The report is shortened here.')
  })

  test('card markers of the chat answer are not shown as text', async () => {
    fetchRunView.mockResolvedValue(view({ text: 'Two findings.\n\n[[card:1]]\n\nSee above.' }))
    result()
    expect(await screen.findByTestId('run-result-report')).not.toHaveTextContent('card:1')
  })

  test('a finished run whose report this reader may not read says so, without a blank sheet', async () => {
    fetchRunView.mockResolvedValue(view({ text: null }))
    result()
    expect(await screen.findByTestId('run-result-empty')).toHaveTextContent('There is no report to read here')
  })

  test('a refused read says the account could not be loaded', async () => {
    fetchRunView.mockRejectedValue(new Error('403'))
    result()
    expect(await screen.findByTestId('run-result-unavailable')).toBeInTheDocument()
  })

  test('a run from before run messages is never fetched', () => {
    result({ run: run({ runMessageId: null, conversationId: null }) })
    expect(fetchRunView).not.toHaveBeenCalled()
    expect(screen.getByTestId('run-result-empty')).toBeInTheDocument()
  })

  test('a second run does not show the previous run’s report while its own is loading', async () => {
    const view = result()
    expect(await screen.findByTestId('run-result-report')).toBeInTheDocument()
    fetchRunView.mockReturnValueOnce(new Promise(() => {}))
    view.rerender(<RunResult projectId="p1" run={run({ id: 'run-2', runMessageId: 'msg-2' })} label="Result" />)
    expect(screen.getByTestId('run-result-loading')).toBeInTheDocument()
    expect(screen.queryByTestId('run-result-report')).not.toBeInTheDocument()
  })
})

describe('a run that has no result', () => {
  test('a failed run names its reason in place of a report', async () => {
    result({ run: run({ status: 'failed', error: 'Raumbuch could not be read.' }) })
    expect(screen.getByTestId('run-result-state')).toHaveTextContent('Failed')
    expect(screen.getByTestId('run-result-failed')).toBeInTheDocument()
    expect(screen.getByTestId('run-result-error')).toHaveTextContent('Raumbuch could not be read.')
    expect(screen.getByTestId('run-result-error').closest('details')).toHaveProperty('open', false)
    expect(screen.queryByTestId('run-result-report')).not.toBeInTheDocument()
  })

  test.each([
    ['skipped', 'Project is paused', 'The project was paused, so the task did not run.'],
    ['skipped', 'Automation disabled for organization', 'Automation was switched off for your office, so the task did not run.'],
    ['skipped', 'The requester is no longer a member of the organization', 'The person who created this task no longer belongs to the office. Create the task again so that it runs.'],
    ['error', null, 'This run could not start. Run the task again.'],
  ] as const)('a run that never started (%s: %s) says why', (status, error, words) => {
    result({ run: run({ status, error }) })
    expect(screen.getByTestId('run-result-failed')).toHaveTextContent(words)
    expect(screen.queryByTestId('run-result-error')).not.toBeInTheDocument()
  })

  test('a run still going says the result comes here', () => {
    result({ run: run({ status: 'running', finishedAt: null }) })
    expect(screen.getByTestId('run-result-running')).toBeInTheDocument()
    expect(screen.getByTestId('run-result-state')).toHaveTextContent('Running')
  })
})

describe('where the result leads', () => {
  test('the thread of the run is one press away, to ask further', async () => {
    result()
    expect(screen.getByTestId('run-result-thread')).toHaveAttribute(
      'href',
      '/app/projects/p1/chat?session=conv-1&run=run-1#message-msg-1',
    )
    expect(screen.queryByTestId('run-result-open')).not.toBeInTheDocument()
  })

  test('a filed report opens as the document, beside the thread', () => {
    result({ run: run({ filedDocumentId: 'doc-9' }) })
    expect(screen.getByTestId('run-result-open')).toHaveAttribute('href', '/app/projects/p1/files?doc=doc-9')
    expect(screen.getByTestId('run-result-thread')).toBeInTheDocument()
  })

  test('a run with no document and no thread offers nothing rather than a dead link', () => {
    result({ run: run({ conversationId: null, runMessageId: null }) })
    expect(screen.queryByTestId('run-result-actions')).not.toBeInTheDocument()
  })
})

describe('the versions a run read', () => {
  const grounding = {
    documents: [
      { documentId: 'd1', name: 'B_GR_EG.pdf', versionId: 'v1', versionNumber: 4, versionLabel: 'Index D', versionAt: '2026-11-28T08:00:00.000Z' },
    ],
    guidelines: [{ kind: 'norm' as const, id: 'oib-2', label: 'OIB-RL 2' }],
    pinnedFrom: null,
  }

  test('are listed under the report, each file with its version', () => {
    result({ run: run({ grounding }) })
    const read = screen.getByTestId('run-result-read')
    expect(within(read).getByTestId('run-result-read-file')).toHaveTextContent('B_GR_EG.pdf· Index D')
    expect(read).toHaveTextContent('OIB-RL 2')
  })

  test('are left out when the run recorded none', () => {
    result()
    expect(screen.queryByTestId('run-result-read')).not.toBeInTheDocument()
  })
})

test('an earlier result offers the way back to the latest one', () => {
  const onShowLatest = vi.fn()
  result({ label: 'Result', onShowLatest })
  screen.getByTestId('run-result-latest').click()
  expect(onShowLatest).toHaveBeenCalled()
})
