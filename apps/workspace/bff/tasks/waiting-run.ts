import 'server-only'
import type { TaskRun } from '@/lib/db/schema/task-model'
import { applyRunLedgerOp } from '@/lib/runs/service'
import * as repository from './repository'
import { recordRunOutcome } from './service'
import { runIdNamedBy } from './task-thread'

export async function parkRun(run: TaskRun): Promise<{ waiting: boolean }> {
  const parked = await repository.markRunWaiting(run.id, run.organizationId)
  if (!parked) return { waiting: false }
  await applyRunLedgerOp(run.id, { op: 'append', status: 'waiting' })
  return { waiting: true }
}

interface WrittenMessage {
  id: string
  role: string
  content: string
  messageType?: string
  metadata?: Record<string, unknown>
}

const NO_ANSWER_MARKS = ['stopped', 'refused'] as const

/** A turn that was stopped, refused or failed left its text in the chat, and the question still open. */
const isAnswer = ({ role, messageType, metadata }: WrittenMessage): boolean =>
  role === 'assistant' &&
  messageType === 'agent_response' &&
  metadata?.routing_decision !== 'error' &&
  !NO_ANSWER_MARKS.some((mark) => metadata?.[mark] === true)

export async function endRunAnsweredIn(
  organizationId: string,
  conversationId: string,
  message: WrittenMessage,
): Promise<void> {
  const runId = runIdNamedBy(conversationId)
  if (!runId || !isAnswer(message)) return
  const run = await repository.findRunById(runId)
  if (run?.organizationId !== organizationId || run.status !== 'waiting') return
  await repository.updateRun(run.id, organizationId, { resultMessageId: message.id })
  await recordRunOutcome({ ...run, resultMessageId: message.id }, { status: 'success', report: message.content }, { onlyIfActive: true })
}
