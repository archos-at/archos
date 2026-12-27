'use client'

import { type ReactNode, Suspense, useCallback, useEffect, useEffectEvent, useRef } from 'react'
import { useSearchParams } from 'next/navigation'
import { useAuth } from '@/adapters/auth'
import { MainLayout } from '@/features/layout'
import { useChatStore } from '@/features/chat/store'
import { useCarriedToChat } from '@/features/chat/hooks/use-carried-to-chat'
import { useNewChatParam } from '@/features/chat/hooks/use-new-chat-param'
import { ChatArrivalProvider, type ChatArrival } from '@/features/layout/hooks/use-thread-phase'
import { linkedSession } from '@/features/chat/stores/server-sides'
import { dropUrlParams } from '@/shared/utils/drop-url-params'
import { useDocumentQuestionArrival } from '@/features/documents/hooks/use-document-question-arrival'

interface PersonalChatClientProps {
  canCollaborate: boolean
  arrival?: ChatArrival
}

const NO_ARRIVAL: ChatArrival = {}

export function opensHere(conversation: { projectId?: string | null; userId: string }, userId: string): boolean {
  return !conversation.projectId && conversation.userId === userId
}

const PersonalChatContent = ({ canCollaborate, arrival }: PersonalChatClientProps): ReactNode => {
  const { isAuthenticated, signIn } = useAuth()
  const enterSide = useChatStore((s) => s.enterSide)
  const loadServerConversations = useChatStore((s) => s.loadServerConversations)
  const startNewSessionDraft = useChatStore((s) => s.startNewSessionDraft)
  const selectConversation = useChatStore((s) => s.selectConversation)
  const conversationCount = useChatStore((s) => s.conversations.length)
  const userId = useChatStore((s) => s.currentUserId)
  const searchParams = useSearchParams()

  const sessionParam = searchParams?.get('session') ?? null
  const newParam = searchParams?.get('new') ?? null
  const enterThisSide = useEffectEvent(() => enterSide(null, sessionParam, newParam !== null))
  useEffect(() => {
    enterThisSide()
    void loadServerConversations(undefined, 'personal')
  }, [loadServerConversations])

  const startNewChat = useCallback(() => {
    startNewSessionDraft()
    dropUrlParams('new', 'session')
  }, [startNewSessionDraft])
  useNewChatParam(newParam, isAuthenticated && Boolean(userId), startNewChat)
  useDocumentQuestionArrival(Boolean(newParam))
  useCarriedToChat(Boolean(newParam))

  const linked = useChatStore((s) => (sessionParam ? linkedSession(s, null, sessionParam) : null))
  useEffect(() => {
    if (sessionParam) void loadServerConversations(undefined, 'personal', sessionParam)
  }, [sessionParam, loadServerConversations])
  const hydrated = useRef<string | null>(null)
  useEffect(() => {
    if (!isAuthenticated || !sessionParam || newParam || !userId || hydrated.current === sessionParam) return
    const target = useChatStore.getState().conversations.find((c) => c.id === sessionParam)
    if (!target) {
      if (linked === 'gone') hydrated.current = sessionParam
      return
    }
    hydrated.current = sessionParam
    if (opensHere(target, userId)) selectConversation(sessionParam)
  }, [isAuthenticated, sessionParam, newParam, userId, conversationCount, linked, selectConversation])

  return (
    <ChatArrivalProvider value={arrival ?? NO_ARRIVAL}>
      <MainLayout isAuthenticated={isAuthenticated} onSignIn={() => void signIn()} canCollaborate={canCollaborate} canChatInProject />
    </ChatArrivalProvider>
  )
}

export const PersonalChatClient = ({ canCollaborate, arrival }: PersonalChatClientProps): ReactNode => (
  <Suspense fallback={null}>
    <PersonalChatContent canCollaborate={canCollaborate} arrival={arrival} />
  </Suspense>
)
