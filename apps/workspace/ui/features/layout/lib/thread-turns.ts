import { endsOnPrompt, isQuestion, turnStartedBy } from '@/features/chat/turn-rows'
import type { ChatMessage } from '@/features/chat/types'
import type { StoredThinkingStep } from '@/lib/conversations/message-provenance'
import type { ProposedChangeStatus } from '@/lib/proposals/types'

export interface ThreadTurn {
  turnId: string
  question: ChatMessage
  messages: ChatMessage[]
}

export interface ThreadTurns {
  byRow: ReadonlyMap<string, ThreadTurn>
  /** One key for the answer's row, whichever message holds it. */
  rowKeyOf: ReadonlyMap<string, string>
  /** The question's row, not its answer's. */
  lastRowId: string | null
  lastMessageId: string | null
  lastQuestionId: string | null
}

export function threadTurns(messages: readonly ChatMessage[], conversationId: string): ThreadTurns {
  const byRow = new Map<string, ThreadTurn>()
  const rowKeyOf = new Map<string, string>()
  let row: string | null = null
  let question: ChatMessage | null = null
  let answerKeyed = false
  const start = (message: ChatMessage, asked: ChatMessage): void => {
    question = asked
    row = message.id
    answerKeyed = false
    byRow.set(row, { turnId: turnStartedBy(conversationId, message)!, question: asked, messages: [] })
  }
  for (const message of messages) {
    if (isQuestion(message)) {
      start(message, message)
      continue
    }
    if (!row || !question) continue
    byRow.get(row)!.messages.push(message)
    if (endsOnPrompt(message)) start(message, question)
    else if (message.messageType === 'agent_response' && !answerKeyed) {
      answerKeyed = true
      rowKeyOf.set(message.id, `answer:${row}`)
    }
  }
  return { byRow, rowKeyOf, lastRowId: row, lastMessageId: messages.at(-1)?.id ?? null, lastQuestionId: (question as ChatMessage | null)?.id ?? null }
}

/** The question a reply's turn works on, while it is the one the thread stands at: the page does not move for the reply. */
export function goesOnUnder(
  { byRow }: ThreadTurns,
  currentTurnId: string | null,
  stoodAt: string | null | undefined
): string | null {
  const current = currentTurnId === null ? undefined : [...byRow.values()].find((turn) => turn.turnId === currentTurnId)
  return current && current.question.id === stoodAt ? current.question.id : currentTurnId
}

/** The steps a decision's turn adds: it opens with the decided call, and the line above already tells how that ended. */
export function stepsAfterDecision(steps: StoredThinkingStep[], status: ProposedChangeStatus | undefined): StoredThinkingStep[] {
  if (status === undefined || status === 'proposed' || status === 'dismissed') return steps
  const repeated = steps.findIndex(({ action }) => action?.target === 'connector-call' && !action.proposed)
  return repeated < 0 ? steps : steps.filter((_, index) => index !== repeated)
}
