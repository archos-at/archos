import { fireEvent, render, screen } from '@/test-utils'
import { describe, expect, test, vi } from 'vitest'
import { RunPage } from './run-page'
import type { TaskRunView } from '../lib/task-view'

const run = (overrides: Partial<TaskRunView> = {}): TaskRunView => ({
  id: 'run-1',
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
  createdAt: '2026-09-15T08:00:00.000Z',
  finishedAt: null,
  error: null,
  ...overrides,
})

function page(props: Partial<React.ComponentProps<typeof RunPage>> = {}) {
  const onPromoteToTask = vi.fn()
  const onBack = vi.fn()
  render(
    <RunPage
      projectId="p1"
      run={run()}
      resolving={false}
      goneReason="deleted"
      canManageJobs
      onPromoteToTask={onPromoteToTask}
      onBack={onBack}
      {...props}
    />,
  )
  return { onPromoteToTask, onBack }
}

describe('a run that belongs to no task', () => {
  test('is a page of its own: what was asked, and the result under it', () => {
    page()
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Aktenvermerk Fluchtwege')
    expect(screen.getByTestId('run-page-goal')).toHaveTextContent('Fasse die Fluchtweglängen')
    expect(screen.getByTestId('run-result')).toBeInTheDocument()
  })

  test('leads back to every run', () => {
    const { onBack } = page()
    fireEvent.click(screen.getByTestId('run-page-back'))
    expect(onBack).toHaveBeenCalled()
  })
})

describe('turning a run into a task', () => {
  test('carries its title and its request into the builder', () => {
    const { onPromoteToTask } = page()
    fireEvent.click(screen.getByTestId('run-page-promote'))
    expect(onPromoteToTask).toHaveBeenCalledWith({
      name: 'Aktenvermerk Fluchtwege',
      prompt: 'Fasse die Fluchtweglängen für die Einreichung zusammen',
    })
  })

  test('is withheld on a scheduled run, which already recurs', () => {
    page({ run: run({ trigger: 'schedule' }) })
    expect(screen.queryByTestId('run-page-promote')).not.toBeInTheDocument()
  })

  test('is withheld without the permission the server enforces', () => {
    page({ canManageJobs: false })
    expect(screen.queryByTestId('run-page-promote')).not.toBeInTheDocument()
  })

  test('is withheld when there is no sentence to carry over', () => {
    page({ run: run({ goal: null }) })
    expect(screen.queryByTestId('run-page-promote')).not.toBeInTheDocument()
  })
})

describe('a link that resolves to nothing', () => {
  test('waits while it is still being checked', () => {
    page({ run: null, resolving: true })
    expect(screen.getByText('Loading')).toBeInTheDocument()
    expect(screen.queryByText('Not found')).not.toBeInTheDocument()
  })

  test('a run the page saw leave reads as deleted', () => {
    page({ run: null, goneReason: 'deleted' })
    expect(screen.getByText(/no longer exists/i)).toBeInTheDocument()
  })

  test('a link that never matched reads as "not here", which is a weaker claim', () => {
    page({ run: null, goneReason: 'unresolved' })
    expect(screen.getByText(/could not be found here/i)).toBeInTheDocument()
  })
})
