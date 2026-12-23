'use client'

import { openQuestionIn } from '../lib/turn-selectors'
import { useChatStore } from '../store'
import { type OpenQuestions, useQuestionDrafts } from './use-question-drafts'

interface AgentQuestionsInput {
  viewerId: string | null | undefined
  skipped: string
  isAttached: (fileName: string) => boolean
}

/** The question the agent waits on, as the composer answers it. */
export function useAgentQuestions({ viewerId, skipped, isAttached }: AgentQuestionsInput): OpenQuestions | null {
  const prompt = useChatStore((state) => {
    const messages = state.currentConversation?.messages
    const open = openQuestionIn(messages)
    return open ? messages?.findLast((message) => message.promptId === open.interactionId) : undefined
  })
  const questions = prompt?.promptQuestions
  const mine = !prompt?.promptFor || prompt.promptFor === viewerId
  const asking = prompt && questions?.length && mine ? { id: prompt.id, questions } : null
  return useQuestionDrafts({ asking, skipped, isAttached })
}
