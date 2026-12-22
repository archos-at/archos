import type { CallToolResult } from '@modelcontextprotocol/client'
import { z } from 'zod'
import { ASK_STATES } from '@/lib/agent-asks/ask-states'
import { SOURCE_KINDS } from '@/shared/vocabularies.generated'
import { answerCardSchema, type AnswerCard } from '@/shared/cards/schemas'
import { drawnCardsOf } from '@/shared/cards/drawn-cards'

const sourceSchema = z.object({
  storedDocumentId: z.string().optional(),
  kind: z.enum(SOURCE_KINDS).optional(),
  name: z.string(),
  page: z.number().optional(),
  clause: z.string().optional(),
  url: z.string(),
  binding: z.string().optional(),
})
export type EvidenceSource = z.infer<typeof sourceSchema>

const askSchema = z.object({
  state: z.enum(ASK_STATES),
  url: z.string().optional(),
  question: z.string().nullable().optional(),
  reason: z.string().nullable().optional(),
  answer: z
    .object({
      sources: z.array(sourceSchema).optional(),
      confidence: z.object({ level: z.enum(['low', 'medium', 'high']), reason: z.string().optional(), cappedReason: z.string().optional() }).optional(),
      confidencePending: z.boolean().optional(),
      drawnCards: z.unknown().optional(),
    })
    .nullable(),
})

export interface Evidence extends Omit<z.infer<typeof askSchema>, 'answer'> {
  answer: (Omit<NonNullable<z.infer<typeof askSchema>['answer']>, 'drawnCards'> & { cards: AnswerCard[] }) | null
}

function cardsOf(stored: unknown): AnswerCard[] {
  return drawnCardsOf(stored).flatMap((card) => {
    const parsed = answerCardSchema.safeParse(card)
    return parsed.success ? [parsed.data] : []
  })
}

export function evidenceOfResult(result: Pick<CallToolResult, 'structuredContent' | 'isError'>): Evidence | null {
  if (result.isError) return null
  const parsed = askSchema.safeParse(result.structuredContent)
  if (!parsed.success) return null
  const { answer, ...ask } = parsed.data
  if (!answer) return { ...ask, answer: null }
  const { drawnCards, ...evidence } = answer
  return { ...ask, answer: { ...evidence, cards: cardsOf(drawnCards) } }
}
