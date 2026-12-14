import { describe, expect, it } from 'vitest'
import { render, screen } from '@/test-utils'
import { TaskCreatedCard } from './TaskCreatedCard'

const TASK = {
  taskId: '00000000-0000-4000-8000-0000000000f1',
  kind: 'submission_check' as const,
  title: 'Einreichcheck: Bauansuchen Haus A',
  goal: 'Mach den Einreichcheck für das Bauansuchen bis Freitag',
  dueAt: '2026-09-18T23:59:59.999Z',
  conversationId: 's_00000000_0000_4000_8000_0000000000f2',
}

describe('TaskCreatedCard — what it reports', () => {
  it('names the kind, the goal and the deadline — the receipt and nothing else', () => {
    render(<TaskCreatedCard {...TASK} />)

    expect(screen.getByText(TASK.title)).toBeInTheDocument()
    expect(screen.getByText(TASK.goal)).toBeInTheDocument()
    expect(screen.getByTestId('task-created-kind')).toHaveTextContent('Submission check')
    expect(screen.getByTestId('task-created-due')).toHaveTextContent('by Sep 18, 2026')
  })
})
