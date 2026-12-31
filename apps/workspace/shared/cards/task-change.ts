import type { AnswerCard } from './schemas'

export const TASK_CREATE_OPERATION = 'task-create'
export const TASK_UPDATE_OPERATION = 'task-update'

const TASK_CHANGES: ReadonlySet<string> = new Set([TASK_CREATE_OPERATION, TASK_UPDATE_OPERATION])

export const proposesTaskChange = (cards: readonly (AnswerCard | null | undefined)[] | undefined): boolean =>
  cards?.some((card) => card?.type === 'operation_proposal' && TASK_CHANGES.has(card.operation)) ?? false
