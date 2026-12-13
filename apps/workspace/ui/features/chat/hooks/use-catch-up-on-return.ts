'use client'

import { useEffect, useRef } from 'react'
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

export function useCatchUpOnReturn(conversationId: string | null | undefined, besideDocumentId: string | null): void {
  const besideBefore = useRef(besideDocumentId)
  const caughtUpAt = useRef(new Map<string, number>())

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
