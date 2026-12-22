import type { StoredThinkingStep, StoredTodo } from '@/lib/conversations/message-provenance'

export const latestTodos = (steps: readonly StoredThinkingStep[]): StoredTodo[] =>
  steps.findLast((step) => step.kind === 'todos' && !step.subagentRunId)?.todos ?? []

export const hasOpenTodo = (todos: readonly StoredTodo[]): boolean =>
  todos.some((todo) => todo.status !== 'completed')
