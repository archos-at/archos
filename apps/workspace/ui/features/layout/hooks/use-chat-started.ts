'use client'

import { usePathname, useSearchParams } from 'next/navigation'
import { linkedSession, useChatStore, type ChatStoreWithHydration } from '@/features/chat/store'
import { isConversationErased } from '@/features/chat/erased-conversations'
import { chatSideOf } from '@/components/shell/rail-mode'
import { selectThreadPhase } from '../lib/thread-phase'
import { useChatArrival } from './use-thread-phase'

interface Link {
  id: string | null
  side: string | null | undefined
}

const linkedChatPending = (state: ChatStoreWithHydration, link: Link): boolean =>
  link.id !== null &&
  state.currentConversation?.id !== link.id &&
  !isConversationErased(link.id) &&
  !(linkedSession(state, link.side, link.id) === 'gone' && !state.conversations.some((conversation) => conversation.id === link.id))

const useLink = (): Link => ({
  id: useSearchParams()?.get('session') ?? null,
  side: chatSideOf(usePathname() ?? ''),
})

export function useLinkedChatPending(): boolean {
  const link = useLink()
  return useChatStore((state) => linkedChatPending(state, link))
}

export function useChatStarted(): boolean {
  const link = useLink()
  const { resumes } = useChatArrival()
  return useChatStore((state) => {
    if ((state.currentConversation?.messages?.length ?? 0) > 0) return true
    if (link.id === null) return resumes === true && selectThreadPhase(state) === 'hydrating'
    if (linkedChatPending(state, link)) return true
    const phase = selectThreadPhase(state)
    return phase === 'hydrating' || phase === 'loading'
  })
}
