import { render, screen, within } from '@/test-utils'
import { describe, expect, test } from 'vitest'
import type { StoredThinkingStep, StoredTodo } from '@/lib/conversations/message-provenance'
import { PlanSteps, currentPlan } from './PlanSteps'

const todos = (id: string, items: StoredTodo[], subagentRunId?: string): StoredThinkingStep => ({
  id,
  userMessageId: 'm1',
  timestamp: '2026-12-01T09:00:00.000Z',
  isComplete: true,
  kind: 'todos',
  todos: items,
  ...(subagentRunId ? { subagentRunId } : {}),
})

const PLAN: StoredTodo[] = [
  { content: 'OIB-RL 2 lesen', status: 'completed' },
  { content: 'Wiener Abweichungen prüfen', status: 'in_progress' },
  { content: 'Antwort schreiben', status: 'pending' },
]

describe('currentPlan', () => {
  test('is the turn’s own latest plan, never a subagent’s', () => {
    const steps = [
      todos('todos', [{ content: 'alt', status: 'pending' }]),
      todos('todos', PLAN),
      todos('todos:run_1', [{ content: 'Teilplan', status: 'pending' }], 'run_1'),
    ]
    expect(currentPlan(steps)).toEqual(PLAN)
  })
})

describe('PlanSteps', () => {
  test('draws every point of the plan with how far it got', () => {
    render(<PlanSteps steps={[todos('todos', PLAN)]} live />)
    const region = screen.getByRole('region', { name: 'Plan' })
    const rows = within(region).getAllByTestId('plan-step')
    expect(rows.map((row) => row.dataset.status)).toEqual(['ok', 'running', 'pending'])
    expect(rows[1]).toHaveTextContent('Wiener Abweichungen prüfen')
    expect(rows[1]).toHaveTextContent('in progress')
  })

  test('a point still in progress when the turn ended no longer spins', () => {
    render(<PlanSteps steps={[todos('todos', PLAN)]} live={false} />)
    expect(screen.getAllByTestId('plan-step')[1].dataset.status).toBe('ended')
  })

  test('draws nothing for a turn without a plan', () => {
    const { container } = render(<PlanSteps steps={[]} live />)
    expect(container).toBeEmptyDOMElement()
  })
})
