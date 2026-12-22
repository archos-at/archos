import { render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'
import { TaskList } from './task-list'
import { cardTimeLabel } from './task-card'
import type { TaskFilter, TaskRunView } from '../lib/task-view'

const task = (overrides: Partial<TaskRunView> = {}): TaskRunView => ({
  id: 'task-1',
  kind: 'document',
  title: 'Aktenvermerk Fluchtwege',
  goal: 'Fasse die Fluchtweglängen für die Einreichung zusammen',
  status: 'succeeded',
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

function list(props: Partial<React.ComponentProps<typeof TaskList>> = {}) {
  const onFilterChange = vi.fn()
  const onSelectTask = vi.fn()
  const utils = render(
    <TaskList
      projectId="p1"
      tasks={[task()]}
      filter={'all' as TaskFilter}
      onFilterChange={onFilterChange}
      onSelectTask={onSelectTask}
      {...props}
    />,
  )
  return { ...utils, onFilterChange, onSelectTask }
}

describe('a task card', () => {
  test('wears the run block’s own line — glyph, status word, tallies — under the title', () => {
    const runSummary = { status: 'running' as const, rounds: 3, docs: 9 }
    const { rerender } = list({ tasks: [task({ status: 'running', runSummary })] })
    const line = screen.getByTestId('run-block-line')
    expect(line).toHaveAttribute('data-status', 'running')
    expect(screen.getByTestId('run-glyph-running')).toBeInTheDocument()
    expect(line).toHaveTextContent('Running · 3 rounds · 9 documents')
    expect(screen.queryByTestId('run-line-open')).not.toBeInTheDocument()

    rerender(
      <TaskList
        projectId="p1"
        tasks={[task({ status: 'queued', runSummary: { status: 'created', rounds: 0, docs: 0 } })]}
        filter={'all' as TaskFilter}
        onFilterChange={vi.fn()}
        onSelectTask={vi.fn()}
      />,
    )
    expect(screen.getByTestId('run-block-line')).not.toHaveTextContent('round')

    rerender(
      <TaskList
        projectId="p1"
        tasks={[
          task({
            status: 'succeeded',
            finishedAt: '2026-09-16T05:00:00.000Z',
            runSummary: { ...runSummary, status: 'done' },
          }),
        ]}
        filter={'all' as TaskFilter}
        onFilterChange={vi.fn()}
        onSelectTask={vi.fn()}
      />,
    )
    const done = screen.getByTestId('run-block-line')
    expect(done).toHaveAttribute('data-status', 'done')
    expect(done).toHaveTextContent(/^Done · 3 rounds · 9 documents · /)
    expect(screen.getByTestId('run-glyph-done')).toBeInTheDocument()
    expect(done.querySelector('time')).toHaveAttribute('datetime', '2026-09-16T05:00:00.000Z')
  })

  test('shows no run line for a row that has no run message', () => {
    list({ tasks: [task({ status: 'succeeded' })] })
    expect(screen.queryByTestId('run-block-line')).not.toBeInTheDocument()
  })

  test('and it opens from the keyboard, because a div that acts as a button must', async () => {
    const user = userEvent.setup()
    const { onSelectTask } = list()
    screen.getByTestId('task-card').focus()
    await user.keyboard('{Enter}')
    expect(onSelectTask).toHaveBeenCalled()
  })

  test('links straight to the result — the reason somebody opened the list', () => {
    list({ tasks: [task({ filedDocumentId: 'doc-9' })] })
    expect(screen.getByTestId('task-card-result')).toHaveAttribute(
      'href',
      '/app/projects/p1/files?doc=doc-9',
    )
  })

  test('following the result does NOT also open the drawer behind it', async () => {
    const user = userEvent.setup()
    const { onSelectTask } = list({ tasks: [task({ filedDocumentId: 'doc-9' })] })
    await user.click(screen.getByTestId('task-card-result'))
    expect(onSelectTask).not.toHaveBeenCalled()
  })

  test('a finished task nobody judged is marked — that is the open loop', () => {
    list({ tasks: [task({ status: 'succeeded', review: null })] })
    expect(screen.getByTestId('task-card-unreviewed')).toBeInTheDocument()
  })

  test('…and the mark goes once somebody has judged it', () => {
    list({ tasks: [task({ status: 'succeeded', review: 'accepted' })] })
    expect(screen.queryByTestId('task-card-unreviewed')).not.toBeInTheDocument()
    expect(screen.getByTestId('task-review')).toHaveTextContent('Accepted')
  })

  test('a failure says what happened in the reader’s words, never in the server’s', () => {
    for (const [status, words] of [['failed', 'This run produced no result.'], ['error', 'This run could not start. Run the task again.']] as const) {
      const { unmount } = list({ tasks: [task({ status, error: '{"detail":"Failed to persist"}' })] })
      expect(screen.getByTestId('task-error')).toHaveTextContent(words)
      expect(screen.queryByText(/Failed to persist/)).not.toBeInTheDocument()
      unmount()
    }
  })
})

describe('the filter row', () => {
  const mixed = [
    task({ id: 'a', status: 'running' }),
    task({ id: 'b', status: 'succeeded', review: null }),
    task({ id: 'c', status: 'succeeded', review: 'accepted' }),
    task({ id: 'd', status: 'failed', error: 'kaputt' }),
  ]

  test('carries the counts, so a filter is never a click to learn nothing', () => {
    list({ tasks: mixed })
    expect(within(screen.getByTestId('task-filter-all')).getByText('4')).toBeInTheDocument()
    expect(within(screen.getByTestId('task-filter-active')).getByText('1')).toBeInTheDocument()
    expect(within(screen.getByTestId('task-filter-unreviewed')).getByText('1')).toBeInTheDocument()
    expect(within(screen.getByTestId('task-filter-failed')).getByText('1')).toBeInTheDocument()
  })

  test('narrows the list to what it names', () => {
    list({ tasks: mixed, filter: 'failed' })
    expect(screen.getAllByTestId('task-card')).toHaveLength(1)
    expect(screen.getByText('Aktenvermerk Fluchtwege')).toBeInTheDocument()
    expect(screen.getByTestId('task-error')).toBeInTheDocument()
  })

  test('an empty NARROWED list says so, and offers the way back', async () => {
    const user = userEvent.setup()
    const { onFilterChange } = list({ tasks: [task({ status: 'succeeded', review: 'accepted' })], filter: 'failed' })
    expect(screen.getByText('Nothing has failed')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Show all tasks' }))
    expect(onFilterChange).toHaveBeenCalledWith('all')
  })
})

describe('the shape of a long list', () => {
  test('groups by recency, newest group first', () => {
    const yesterday = new Date()
    yesterday.setDate(yesterday.getDate() - 1)
    const older = new Date()
    older.setDate(older.getDate() - 20)

    list({
      tasks: [
        task({ id: 'a', createdAt: new Date().toISOString() }),
        task({ id: 'b', createdAt: yesterday.toISOString() }),
        task({ id: 'c', createdAt: older.toISOString() }),
      ],
    })
    const headings = screen.getAllByRole('heading', { level: 2 }).map((node) => node.textContent)
    expect(headings).toEqual(['Today', 'Yesterday', 'Earlier'])
  })
})

describe('the three states that are not a list', () => {
  test('nothing yet reads as an invitation', () => {
    list({ tasks: [] })
    expect(screen.getByText('No runs yet')).toBeInTheDocument()
  })

  test('a failed load says the rest of the project is fine, and offers a retry', async () => {
    const user = userEvent.setup()
    const onRetry = vi.fn()
    list({ tasks: [], failed: true, onRetry })
    expect(screen.getByText('The task list could not be loaded')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onRetry).toHaveBeenCalled()
  })

  test('loading is a skeleton, never an empty state that claims there is nothing', () => {
    list({ tasks: [], loading: true })
    expect(screen.getByTestId('task-list-loading')).toBeInTheDocument()
    expect(screen.queryByText('No runs yet')).not.toBeInTheDocument()
  })
})

describe('when a card says it was made', () => {
  const now = Date.parse('2026-10-15T12:00:00Z')

  test('relative within a day', () => {
    expect(cardTimeLabel('2026-10-15T09:00:00Z', 'de', now)).toMatch(/Stunden/)
  })

  test('the exact date after a day, because a phone has no hover title', () => {
    expect(cardTimeLabel('2026-10-12T09:00:00Z', 'de', now)).toMatch(/12\.10\.2026/)
  })
})
