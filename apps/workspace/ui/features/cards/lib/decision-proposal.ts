import type { z } from 'zod'
import { DECISION_OPERATIONS } from '@/lib/project-decisions/operations'
import {
  answerDecisionsSchema,
  correctDecisionSchema,
  decideQuestionSchema,
  recordDecisionSchema,
  setAttachedSchema,
  setReplacedSchema,
  type AnswerDecisionsRequest,
  type CorrectDecisionRequest,
  type DecideQuestionRequest,
  type RecordDecisionRequest,
  type SetAttachedRequest,
  type SetReplacedRequest,
} from '@/lib/project-decisions/wire'

interface About {
  /** Every stored decision the change names; without one of them it cannot be judged. */
  readonly decisionIds: readonly string[]
  readonly read: readonly { decisionId: string; revision: number }[]
}

export type ProposedDecisionChange = About &
  (
    | ({ act: 'record'; replaces: SetReplacedRequest['replaces']; byThePerson: boolean } & Omit<RecordDecisionRequest, 'replaces'>)
    | ({ act: 'decide'; decisionId: string } & DecideQuestionRequest)
    | ({ act: 'correct'; decisionId: string } & CorrectDecisionRequest)
    | ({ act: 'replaces'; decisionId: string } & SetReplacedRequest)
    | ({ act: 'attach'; decisionId: string } & SetAttachedRequest)
    | ({ act: 'answer' } & AnswerDecisionsRequest)
  )

const parsed = <T extends z.ZodType>(schema: T, body: unknown): z.infer<T> | null => {
  const result = schema.safeParse(body)
  return result.success ? result.data : null
}

/** Null for an input the log would refuse: the card then offers no yes. */
export function proposedDecisionChange(operation: string, input: Record<string, unknown>): ProposedDecisionChange | null {
  const { body } = input
  const params = (input.params ?? {}) as Record<string, unknown>
  const decisionId = typeof params.decisionId === 'string' ? params.decisionId : null
  const about = (revision: number, others: readonly string[] = []) => ({
    decisionIds: [decisionId!, ...others],
    read: [{ decisionId: decisionId!, revision }],
  })
  if (operation === DECISION_OPERATIONS.record) {
    const given = parsed(recordDecisionSchema, body)
    if (!given) return null
    const replaces = given.replaces ?? []
    return { ...given, act: 'record', replaces, byThePerson: given.decidedByUserId === 'me', decisionIds: replaces.map((one) => one.decisionId), read: [] }
  }
  if (operation === DECISION_OPERATIONS.answer) {
    const given = parsed(answerDecisionsSchema, body)
    return given && { ...given, act: 'answer', decisionIds: given.answers.map((one) => one.decisionId), read: given.answers }
  }
  if (!decisionId) return null
  if (operation === DECISION_OPERATIONS.decide) {
    const given = parsed(decideQuestionSchema, body)
    return given && { ...given, act: 'decide', decisionId, ...about(given.revision) }
  }
  if (operation === DECISION_OPERATIONS.correct) {
    const given = parsed(correctDecisionSchema, body)
    return given && { ...given, act: 'correct', decisionId, ...about(given.revision) }
  }
  if (operation === DECISION_OPERATIONS.replaces) {
    const given = parsed(setReplacedSchema, body)
    return given && { ...given, act: 'replaces', decisionId, ...about(given.revision, given.replaces.map((one) => one.decisionId)) }
  }
  if (operation === DECISION_OPERATIONS.attach) {
    const given = parsed(setAttachedSchema, body)
    return given && { ...given, act: 'attach', decisionId, ...about(given.revision) }
  }
  return null
}
