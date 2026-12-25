import type { AnswerCard } from './schemas'

const STORED_AT_THE_CALL: ReadonlySet<AnswerCard['type']> = new Set(['operation_proposal', 'file_operation_proposal', 'memory_proposal'])

export const storedProposalOf = (card: AnswerCard | null | undefined): string | null =>
  card && STORED_AT_THE_CALL.has(card.type) && 'proposal_id' in card ? (card.proposal_id ?? null) : null

/** A proposal the agent's call stored stands before the text that comments on it: it is there first, and keeps its place. */
export const leadsAnswer = (card: AnswerCard | null | undefined): boolean => Boolean(storedProposalOf(card))

export const leadingIndices = (cards: readonly (AnswerCard | null | undefined)[] | null | undefined): number[] =>
  (cards ?? []).flatMap((card, index) => (leadsAnswer(card) ? [index] : []))
