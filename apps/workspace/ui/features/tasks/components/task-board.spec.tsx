import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { TaskBoard } from './task-board'

const board = (loading: boolean) => (
  <TaskBoard
    projectId="p1"
    tasks={[]}
    lastRunOf={() => null}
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
})
