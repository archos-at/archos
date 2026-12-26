import { render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'
import { TaskList } from './task-list'
import { cardTimeLabel } from './task-run-row'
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
  const utils = render(
    <TaskList
      projectId="p1"
      tasks={[task()]}
      filter={'all' as TaskFilter}
      onFilterChange={onFilterChange}
      {...props}
    />,
  )
  return { ...utils, onFilterChange }
}

describe('a row of the run list', () => {
  test('opens the chat of the run', () => {
    list({ tasks: [task({ conversationId: 's_run_1', runMessageId: 'm-1' })] })
    expect(screen.getByRole('link', { name: 'Open “Aktenvermerk Fluchtwege”' })).toHaveAttribute(
      'href',
      '/app/projects/p1/chat?session=s_run_1&run=task-1#message-m-1',
    )
  })

  test('without a chat it says why and opens nothing', () => {
    list({ tasks: [task({ status: 'error', error: 'HTTP 503' })] })
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    expect(screen.getByTestId('task-row-problem')).toHaveTextContent('This run could not start. Run the automation again.')
    expect(screen.queryByText(/503/)).not.toBeInTheDocument()
  })

  test('saves a request as a task, unless it already recurs, has no words or the reader may not', async () => {
    const user = userEvent.setup()
    const onSaveAsTask = vi.fn()
    const asked = task({ id: 'asked' })
    const { unmount } = list({
      onSaveAsTask,
      tasks: [asked, task({ id: 'recurs', trigger: 'schedule' }), task({ id: 'wordless', goal: null })],
    })
    await user.click(screen.getByRole('button', { name: 'Save “Aktenvermerk Fluchtwege” as an automation' }))
    expect(onSaveAsTask).toHaveBeenCalledWith(asked)
    unmount()
    list({ tasks: [asked] })
    expect(screen.queryByTestId('task-row-promote')).not.toBeInTheDocument()
  })
})

describe('the filter row', () => {
  const mixed = [
    task({ id: 'a', status: 'running' }),
    task({ id: 'b', status: 'waiting' }),
    task({ id: 'c', status: 'succeeded', review: 'accepted' }),
    task({ id: 'd', status: 'failed', error: 'kaputt' }),
  ]

  test('carries the counts, so a filter is never a click to learn nothing', () => {
    list({ tasks: mixed })
    expect(within(screen.getByTestId('task-filter-all')).getByText('4')).toBeInTheDocument()
    expect(within(screen.getByTestId('task-filter-active')).getByText('1')).toBeInTheDocument()
    expect(within(screen.getByTestId('task-filter-waiting')).getByText('1')).toBeInTheDocument()
    expect(within(screen.getByTestId('task-filter-failed')).getByText('1')).toBeInTheDocument()
  })

  test('narrows the list to what it names', () => {
    list({ tasks: mixed, filter: 'failed' })
    expect(screen.getAllByTestId('task-row')).toHaveLength(1)
    expect(screen.getByText('Aktenvermerk Fluchtwege')).toBeInTheDocument()
  })

  test('an empty NARROWED list says so, and offers the way back', async () => {
    const user = userEvent.setup()
    const { onFilterChange } = list({ tasks: [task({ status: 'succeeded', review: 'accepted' })], filter: 'failed' })
    expect(screen.getByText('Nothing has failed')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Show all automations' }))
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
  test('a failed load says the rest of the project is fine, and offers a retry', async () => {
    const user = userEvent.setup()
    const onRetry = vi.fn()
    list({ tasks: [], failed: true, onRetry })
    expect(screen.getByText('The automation list could not be loaded')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onRetry).toHaveBeenCalled()
  })

  test('loading is a skeleton, never an empty state that claims there is nothing', () => {
    list({ tasks: [], loading: true })
    expect(screen.getByTestId('task-list-loading')).toBeInTheDocument()
    expect(screen.queryByText('No runs yet')).not.toBeInTheDocument()
  })
})

describe('when a row says it was made', () => {
  const now = Date.parse('2026-10-15T12:00:00Z')

  test('relative within a day', () => {
    expect(cardTimeLabel('2026-10-15T09:00:00Z', 'de', now)).toMatch(/Stunden/)
  })

  test('the exact date after a day, because a phone has no hover title', () => {
    expect(cardTimeLabel('2026-10-12T09:00:00Z', 'de', now)).toMatch(/12\.10\.2026/)
  })
})
