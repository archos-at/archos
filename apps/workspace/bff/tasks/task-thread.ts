import { v5 as uuidv5 } from 'uuid'

export function taskThreadConversationId(definitionId: string): string {
  return `s_${uuidv5(`grid:task-thread:${definitionId}`, uuidv5.URL).replace(/-/g, '_')}`
}

export function isTaskThread(conversation: { id?: string | null; jobId?: string | null }): boolean {
  if (!conversation.jobId || !conversation.id) return false
  return conversation.id === taskThreadConversationId(conversation.jobId)
}

export function runChatId(runId: string): string {
  return `s_${runId.replace(/-/g, '_')}`
}

export function runIdNamedBy(conversationId: string): string | null {
  const match = /^s_([0-9a-f]{8}(?:_[0-9a-f]{4}){3}_[0-9a-f]{12})$/.exec(conversationId)
  return match ? match[1].replace(/_/g, '-') : null
}

export function runMessageId(runId: string): string {
  return uuidv5(`grid:run:${runId}`, uuidv5.URL)
}

export function runAssignmentMessageId(runId: string): string {
  return uuidv5(`grid:run-assignment:${runId}`, uuidv5.URL)
}
