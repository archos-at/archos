'use client'

import { useCallback } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useChatStore } from '@/features/chat/store'
import { projectChatHref } from '../components/reading/reading-chat-band'

/** Sends the question where the project's chat is already open, and carries it to the chat where it is not. */
export function useAskProject(projectId: string): (question: string) => void {
  const pathname = usePathname()
  const router = useRouter()
  return useCallback(
    (question) => {
      const { chatSendFn, setComposerPrefill } = useChatStore.getState()
      const chat = projectChatHref(projectId)
      if (chatSendFn && pathname === chat) return chatSendFn(question)
      setComposerPrefill(question)
      if (pathname !== chat) router.push(chat)
    },
    [pathname, projectId, router]
  )
}
