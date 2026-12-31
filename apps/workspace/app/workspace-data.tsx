'use client'

import { useEffect, useRef } from 'react'
import { useChatStore } from '@/features/chat/store'
import { useUnsavedChats } from '@/features/chat/hooks/use-unsaved-chats'
import { sourcesOfConversation } from '@/features/chat/lib/conversation-sources'
import { useUnsentPages } from '@/features/documents/pages/hooks/use-unsent-pages'
import { useLayoutStore } from '@/features/layout/store'

const useDataSourcesInit = (): void => {
  const fetchDataSources = useLayoutStore((state) => state.fetchDataSources)
  const availableDataSources = useLayoutStore((state) => state.availableDataSources)

  useEffect(() => {
    if (availableDataSources === null) {
      void fetchDataSources()
    }
  }, [fetchDataSources, availableDataSources])
}

const useDataSourceSessionRestore = (): void => {
  const availableDataSources = useLayoutStore((state) => state.availableDataSources)
  const setEnabledDataSources = useLayoutStore((state) => state.setEnabledDataSources)
  const conversationId = useChatStore((state) => state.currentConversation?.id)
  const restoredRef = useRef(false)

  useEffect(() => {
    if (restoredRef.current || !availableDataSources) return

    const conversation = useChatStore.getState().currentConversation
    if (!conversation) return

    setEnabledDataSources(sourcesOfConversation(conversation, availableDataSources))
    restoredRef.current = true
  }, [availableDataSources, conversationId, setEnabledDataSources])
}

const useConversationsInit = (): void => {
  const loadedRef = useRef(false)

  useEffect(() => {
    if (loadedRef.current) return
    loadedRef.current = true
    void useChatStore.getState().loadServerConversations()
  }, [])
}

/** Loads the sources and chats of the signed-in person and sends what an earlier tab left unsaved. Pages outside the workspace never mount it. */
export const WorkspaceData = (): null => {
  useDataSourcesInit()
  useDataSourceSessionRestore()
  useConversationsInit()
  useUnsavedChats()
  useUnsentPages()
  return null
}
