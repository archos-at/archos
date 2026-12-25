import type { AnswerCard } from './schemas'

export const CAD_CHANGE_APPLY = 'cad-change-apply'
export const CAD_PUBLISH = 'cad-publish'

const MODEL_CHANGES: ReadonlySet<string> = new Set([CAD_CHANGE_APPLY, CAD_PUBLISH])

export const proposesModelChange = (cards: readonly (AnswerCard | null | undefined)[] | undefined): boolean =>
  cards?.some((card) => card?.type === 'operation_proposal' && MODEL_CHANGES.has(card.operation)) ?? false
