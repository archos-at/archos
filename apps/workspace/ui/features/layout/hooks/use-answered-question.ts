import { useEffect, useRef, useState } from 'react'
import type { ChatMessage } from '@/features/chat/types'
import type { ThreadScrollState } from './use-thread-scroll'

const isPrompt = (message: ChatMessage): boolean => message.messageType === 'prompt'
const isOwnWords = (message: ChatMessage): boolean => message.messageType === 'user' || message.role === 'user'

/** Answering a question sends no message, so the thread goes to the end by itself, and the answer then stands at the top. */
export function useAnsweredQuestion(
  scroll: ThreadScrollState,
  {
    conversationId,
    messages,
    ownTurnRunning,
    scrollToLatest,
  }: {
    conversationId: string | undefined
    messages: readonly ChatMessage[]
    ownTurnRunning: boolean
    scrollToLatest: () => void
  }
): string | null {
  const { followRef, lastReaderInputRef } = scroll
  const askedRef = useRef<{ conversationId: string | undefined; promptId: string } | null>(null)
  const awaitedRef = useRef<string | null>(null)
  const [answer, setAnswer] = useState<{ conversationId: string | undefined; id: string } | null>(null)

  useEffect(() => {
    if (askedRef.current && askedRef.current.conversationId !== conversationId) {
      askedRef.current = null
      awaitedRef.current = null
    }
    const prompt = messages.findLast(isPrompt)
    if (prompt && !prompt.isPromptResponded) {
      askedRef.current = { conversationId, promptId: prompt.id }
      awaitedRef.current = null
      return
    }
    if (prompt && askedRef.current?.promptId === prompt.id && ownTurnRunning && awaitedRef.current === null) {
      awaitedRef.current = prompt.id
      lastReaderInputRef.current = -Infinity
      scrollToLatest()
    }
    if (awaitedRef.current === null) return
    const after = messages.slice(messages.findIndex(({ id }) => id === awaitedRef.current) + 1)
    const next = after[0]
    if (!next) return
    askedRef.current = null
    awaitedRef.current = null
    if (!isOwnWords(next) && followRef.current) setAnswer({ conversationId, id: next.id })
  }, [conversationId, messages, ownTurnRunning, scrollToLatest, followRef, lastReaderInputRef])

  return answer?.conversationId === conversationId ? (answer?.id ?? null) : null
}
