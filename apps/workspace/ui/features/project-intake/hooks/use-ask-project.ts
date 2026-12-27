'use client'

import { useCallback, useEffect, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useChatStore } from '@/features/chat/store'
import { projectChatHref } from '../components/reading/reading-chat-band'

/** Waits until the setup is closed: the chat writes its session into the address, and an open setup back with it. */
export function useAskProject(projectId: string, setupOpen: boolean): (question: string) => void {
  const pathname = usePathname()
  const router = useRouter()
  const askThroughComposer = useChatStore((state) => state.askThroughComposer)
  const [waiting, setWaiting] = useState<string | null>(null)
  const chat = projectChatHref(projectId)

  useEffect(() => {
    if (waiting === null || setupOpen) return
    if (pathname !== chat) return router.push(chat)
    setWaiting(null)
    askThroughComposer(waiting)
  }, [askThroughComposer, chat, pathname, router, setupOpen, waiting])

  return useCallback((question) => setWaiting(question), [])
}
