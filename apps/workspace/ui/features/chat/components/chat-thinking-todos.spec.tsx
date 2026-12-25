// @disk-inputs: ../../contracts/wire/v2/**, ../contracts/wire/v2, contracts/wire/v2
import { render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'
import { sanitizeThinkingSteps, type StoredTodo } from '@/lib/conversations/message-provenance'
import { storedStep, storedSteps } from '@/test-utils/wire-v2-steps'
import { ChatThinking } from './ChatThinking'

vi.mock('@/hooks/use-reduced-motion', () => ({ useReducedMotion: () => true }))

const list = (todos: StoredTodo[]) => ({ id: 'todos', kind: 'todos', todos })
const OPEN: StoredTodo[] = [
  { text: 'Check the escape routes', status: 'completed' },
  { text: 'Compare the stairs', status: 'in_progress' },
  { text: 'Write the report', status: 'pending' },
]
const DONE = OPEN.map((todo) => ({ ...todo, status: 'completed' as const }))

const statuses = () =>
  within(screen.getByRole('list', { name: 'To-do list' }))
    .getAllByRole('listitem')
    .map((item) => item.getAttribute('data-status'))

describe('the to-do list of a turn', () => {
  test('is in view while the agent works, without opening the panel', () => {
    render(<ChatThinking steps={[storedStep(list(OPEN))]} isThinking />)

    expect(statuses()).toEqual(['completed', 'in_progress', 'pending'])
    expect(screen.getByText('1 of 3 done')).toBeVisible()
    expect(screen.getByText('Compare the stairs')).toHaveTextContent('Compare the stairs, in progress')
  })

  test('shows the latest list only', () => {
    render(<ChatThinking steps={storedSteps([list(OPEN), list(DONE)])} isThinking />)

    expect(screen.getByText('3 of 3 done')).toBeVisible()
    expect(screen.getAllByTestId('todo-list')).toHaveLength(1)
  })

  test('says what stayed open once the turn ended, and nothing runs any more', () => {
    render(<ChatThinking steps={[storedStep(list(OPEN))]} isThinking={false} />)

    expect(statuses()).toEqual(['completed', 'pending', 'pending'])
  })

  test('moves into the panel once everything is done', async () => {
    render(<ChatThinking steps={[storedStep(list(DONE))]} isThinking={false} />)

    expect(screen.queryByTestId('todo-list')).not.toBeInTheDocument()
    await userEvent.setup().click(screen.getAllByRole('button')[0])
    expect(statuses()).toEqual(['completed', 'completed', 'completed'])
  })

  test('is stored with the answer, without items no reader could show', () => {
    const step = { ...storedStep(list(OPEN)), todos: [...OPEN, { text: '', status: 'pending' }, { text: 'x', status: 'later' }] }

    expect(sanitizeThinkingSteps([step])?.[0].todos).toEqual(OPEN)
  })
})
