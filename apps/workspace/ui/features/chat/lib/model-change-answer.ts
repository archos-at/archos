import { CAD_CHANGE_APPLY, CAD_PUBLISH } from '@/features/cards/lib/cad-proposal'
import type { AnswerCard } from '@/shared/cards/schemas'

const MODEL_CHANGES: ReadonlySet<string> = new Set([CAD_CHANGE_APPLY, CAD_PUBLISH])

export const proposesModelChange = (cards: readonly (AnswerCard | null | undefined)[] | undefined): boolean =>
  cards?.some((card) => card?.type === 'operation_proposal' && MODEL_CHANGES.has(card.operation)) ?? false
