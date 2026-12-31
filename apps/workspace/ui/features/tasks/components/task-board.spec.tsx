import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import type { TaskView } from '@/lib/tasks/task-wire'
import { TaskBoard } from './task-board'

const weeklyTask = (): TaskView => ({
  id: 't1', projectId: 'p1', name: 'Weekly report', prompt: 'p', skillName: null, output: 'chat', dataSources: null, grounding: null, pinnedAt: null,
  templateId: null, template: null, enabled: true, scheduleCron: '0 8 * * 1', scheduleTimezone: 'Europe/Vienna', dueAt: null, nextRunAt: '2099-01-05T07:00:00.000Z',
  lastRunAt: null, createdBy: 'user_1', createdAt: '2026-12-01T08:00:00.000Z', updatedAt: '2026-12-01T08:00:00.000Z',
})

const board = (loading: boolean, tasks: TaskView[] = []) => (
  <TaskBoard
    projectId="p1"
    tasks={tasks}
    loading={loading}
    mayManage={() => true}
    onSelect={vi.fn()}
    onRun={vi.fn()}
    onToggle={vi.fn()}
  />
)

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.querySelector('[data-testid="task-board"]') ? 90 : 200
  })
})

afterEach(() => vi.restoreAllMocks())

describe('TaskBoard', () => {
  it('takes its own height at once when the first answer arrives, so the runs under it do not travel', () => {
    const { rerender } = render(board(true))
    rerender(board(false))
    const frame = screen.getByTestId('task-board').parentElement!
    expect(frame.style.height).toBe('')
    expect(frame.style.overflow).toBe('')
  })

  it('promises no next run once its creator can no longer open the project', () => {
    const weekly = weeklyTask()
    const { rerender } = render(board(false, [weekly]))
    expect(screen.getByText(/next run/i)).toBeInTheDocument()
    rerender(board(false, [{ ...weekly, ownerGone: true }]))
    expect(screen.queryByText(/next run/i)).toBeNull()
    expect(screen.getByText(/no longer runs/)).toBeInTheDocument()
  })
})
