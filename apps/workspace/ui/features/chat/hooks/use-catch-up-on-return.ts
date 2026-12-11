'use client'

import { useEffect, useRef } from 'react'
import { useChatStore } from '../store'

const catchUp = (conversationId: string): void => {
  void useChatStore.getState().hydrateConversationMessages(conversationId)
}

export function useCatchUpOnReturn(conversationId: string | null | undefined, besideDocumentId: string | null): void {
  const besideBefore = useRef(besideDocumentId)

  useEffect(() => {
    const before = besideBefore.current
    besideBefore.current = besideDocumentId
    if (conversationId && besideDocumentId && besideDocumentId !== before) catchUp(conversationId)
  }, [conversationId, besideDocumentId])

  useEffect(() => {
    if (!conversationId) return
    const onVisible = () => {
      if (document.visibilityState === 'visible') catchUp(conversationId)
    }
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) catchUp(conversationId)
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('pageshow', onShow)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('pageshow', onShow)
    }
  }, [conversationId])
}
