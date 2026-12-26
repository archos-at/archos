import 'server-only'

import {
  deleteConversationInOrg,
  insertConversation,
  insertMessages,
} from '@/lib/conversations/repository'
import { findRunChatMessages } from '@/lib/conversations/run-chat-rows'
import { SENT_AUTOMATICALLY } from '@/lib/conversations/sent-automatically'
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
  onlyForRequester?: boolean
}

export async function openRunChat(run: RunChatOpening): Promise<string> {
  const id = runChatId(run.runId)
  await insertConversation({
    id,
    organizationId: run.organizationId,
    createdBy: run.requesterUserId,
    title: run.title,
    projectId: run.projectId,
    visibility: run.onlyForRequester ? 'private' : 'project',
    jobId: run.definitionId,
    startedByAgent: true,
  })
  await insertMessages([
    {
      id: runAssignmentMessageId(run.runId),
      conversationId: id,
      role: 'user',
      content: run.assignment,
      metadata: { messageType: 'user', [SENT_AUTOMATICALLY]: true },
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

export async function buildConversationRunBlock(conversationId: string, organizationId: string): Promise<string | null> {
  const runId = runIdNamedBy(conversationId)
  if (!runId) return null
  const [asked, answered] = [runAssignmentMessageId(runId), runMessageId(runId)]
  const contents = await findRunChatMessages(organizationId, conversationId, [asked, answered])
  const answer = contents.get(answered)
  if (answer === undefined) return null
  return [
    CONVERSATION_RUN_HEADER,
    'assignment:',
    (contents.get(asked) ?? '').trim().slice(0, RUN_ASSIGNMENT_MAX_CHARS) || '(not recorded)',
    '',
    'result:',
    stripCardMarkers(answer).trim().slice(0, RUN_REPORT_MAX_CHARS) || '(no result so far)',
  ].join('\n')
}
