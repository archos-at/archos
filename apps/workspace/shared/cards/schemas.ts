import { z } from 'zod'
import { answerCardSchema, projectProfilePatchCardSchema, type CalculationOperandData, type CalculationStepData } from './generated'
import { modernizeAnswerCard } from './legacy'
import { storedDrawingCardSchema } from './stored-drawing'

export { answerCardSchema, projectProfilePatchCardSchema }
export type * from './generated'

/** What a chat can hold: the cards an answer carries today, and the drawings older answers were stored with. */
export const storedCardSchema = z.discriminatedUnion('type', [...answerCardSchema.options, storedDrawingCardSchema])

export type AnswerCard = z.infer<typeof storedCardSchema>

export type DimStatus = 'pass' | 'warning' | 'fail' | 'needs_input'
export type Provenance = NonNullable<CalculationOperandData['provenance']>
export type CalculationOperation = CalculationStepData['operation']

export function validateAnswerCards(raw: unknown): (AnswerCard | undefined)[] {
  if (!Array.isArray(raw)) return []
  return raw.map((item) => {
    const result = storedCardSchema.safeParse(modernizeAnswerCard(item))
    if (result.success) {
      return result.data
    }
    const cardType =
      typeof item === 'object' && item !== null && 'type' in item ? (item as { type: unknown }).type : 'unknown'
    console.warn('[AnswerCards] Dropping card that failed schema validation', cardType, result.error.issues)
    return undefined
  })
}
