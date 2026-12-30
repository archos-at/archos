import { useChatStore } from './store'
import type { ChatMessage } from './types'

type Question = Pick<ChatMessage, 'content' | 'mentions' | 'answerExcerpt'>

/** Puts a question that was sent back into the message box, to change it and ask again. What was said stays. */
export function askAgain({ content, mentions, answerExcerpt }: Question): void {
  const { currentConversation, getComposerDraft, setComposerExcerpt, setComposerPrefill } = useChatStore.getState()
  const conversationId = currentConversation?.id
  if (answerExcerpt && conversationId && getComposerDraft(conversationId).trim() === '') setComposerExcerpt({ ...answerExcerpt, conversationId })
  setComposerPrefill(content, mentions)
}

export function lastQuestionOf(messages: readonly ChatMessage[], userId: string | null): ChatMessage | undefined {
  return messages.findLast(
    ({ messageType, sentAutomatically, authorUserId, content }) =>
      messageType === 'user' && !sentAutomatically && (!authorUserId || authorUserId === userId) && content.trim() !== ''
  )
}
