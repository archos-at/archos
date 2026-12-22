import 'server-only'

import {
  deleteConversationInOrg,
  findMessageInConversation,
  insertConversation,
  insertMessages,
} from '@/lib/conversations/repository'
import { SENT_AUTOMATICALLY_METADATA_KEY } from '@/lib/conversations/sent-automatically'
import { stripCardMarkers } from '@/lib/text/card-markers'
import { RUN_REPORT_MAX_CHARS } from './task-wire'
import { runAssignmentMessageId, runChatId, runIdNamedBy, runMessageId } from './task-thread'

export interface RunChatOpening {
  runId: string
  organizationId: string
  projectId: string
  definitionId: string | null
  requesterUserId: string
  title: string
  assignment: string
}

export async function openRunChat(run: RunChatOpening): Promise<string> {
  const id = runChatId(run.runId)
  await insertConversation({
    id,
    organizationId: run.organizationId,
    createdBy: run.requesterUserId,
    title: run.title,
    projectId: run.projectId,
    visibility: 'project',
    jobId: run.definitionId,
    startedByAgent: true,
  })
  await insertMessages([
    {
      id: runAssignmentMessageId(run.runId),
      conversationId: id,
      role: 'user',
      content: run.assignment,
      metadata: { messageType: 'user', [SENT_AUTOMATICALLY_METADATA_KEY]: true },
      createdAt: new Date(),
    },
  ])
  return id
}

export async function discardRunChat(runId: string, organizationId: string): Promise<void> {
  try {
    await deleteConversationInOrg(runChatId(runId), organizationId)
  } catch (error) {
    console.warn('[runs] could not remove the empty chat of run', runId, error)
  }
}

export const CONVERSATION_RUN_HEADER = 'CONVERSATION_RUN v1'
export const RUN_ASSIGNMENT_MAX_CHARS = 4_000

export async function buildConversationRunBlock(conversationId: string): Promise<string | null> {
  const runId = runIdNamedBy(conversationId)
  if (!runId) return null
  const answer = await findMessageInConversation(conversationId, runMessageId(runId))
  if (!answer) return null
  const assignment = await findMessageInConversation(conversationId, runAssignmentMessageId(runId))
  const report = stripCardMarkers(answer.content ?? '').trim()
  return [
    CONVERSATION_RUN_HEADER,
    'assignment:',
    (assignment?.content ?? '').trim().slice(0, RUN_ASSIGNMENT_MAX_CHARS) || '(not recorded)',
    '',
    'result:',
    report.slice(0, RUN_REPORT_MAX_CHARS) || '(no result so far)',
  ].join('\n')
}
