'use client'

import { useEffect, useRef } from 'react'
import { useLiveEvents } from '@/features/collaboration/hooks/use-live-events'
import { useChatStore } from '../store'

const RETURN_REREAD_MIN_MS = 30_000

/** Only a chat this browser shows messages of: an empty one is the opening's to fill, a shared one its live thread's. */
const catchesUp = (conversationId: string): boolean => {
  const conversation = useChatStore.getState().conversations.find((c) => c.id === conversationId)
  return Boolean(conversation && !conversation.shared && conversation.messages.length > 0)
}

const catchUp = (conversationId: string, caughtUpAt: Map<string, number>): void => {
  const now = Date.now()
  const last = caughtUpAt.get(conversationId)
  if (!catchesUp(conversationId) || (last !== undefined && now - last < RETURN_REREAD_MIN_MS)) return
  caughtUpAt.set(conversationId, now)
  void useChatStore.getState().hydrateConversationMessages(conversationId)
}

/** Everything this window wrote itself it has already, answers to questions included. */
const showsAlready = (conversationId: string, messageId: string): boolean => {
  const messages = useChatStore.getState().conversations.find((c) => c.id === conversationId)?.messages
  const shown = messages?.find((message) => message.id === messageId)
  return shown !== undefined && (shown.messageType !== 'prompt' || shown.isPromptResponded === true)
}

export function useCatchUpOnReturn(conversationId: string | null | undefined, besideDocumentId: string | null): void {
  const besideBefore = useRef(besideDocumentId)
  const caughtUpAt = useRef(new Map<string, number>())
  const reading = useRef(Promise.resolve())

  useLiveEvents({
    enabled: Boolean(conversationId),
    onEvent: (event) => {
      if (event.kind !== 'conversation.message' || event.conversationId !== conversationId) return
      const { conversationId: open, messageId } = event
      reading.current = reading.current.then(async () => {
        if (catchesUp(open) && !showsAlready(open, messageId)) await useChatStore.getState().hydrateConversationMessages(open)
      })
    },
  })

  useEffect(() => {
    const before = besideBefore.current
    besideBefore.current = besideDocumentId
    if (conversationId && besideDocumentId && besideDocumentId !== before) catchUp(conversationId, caughtUpAt.current)
  }, [conversationId, besideDocumentId])

  useEffect(() => {
    if (!conversationId) return
    const onVisible = () => {
      if (document.visibilityState === 'visible') catchUp(conversationId, caughtUpAt.current)
    }
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) catchUp(conversationId, caughtUpAt.current)
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('pageshow', onShow)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('pageshow', onShow)
    }
  }, [conversationId])
}
