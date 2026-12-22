'use client'

import { useEffect, useCallback, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useSearchParams, usePathname } from 'next/navigation'
import { useChatStore } from '@/features/chat/store'
import { openOnSide, resumableSessionId } from '@/features/chat/lib/resume-session'
import { rememberedOnSide } from '@/features/chat/lib/project-scope'
import { linkedSession } from '@/features/chat/stores/server-sides'
import { chatSideOf } from '@/components/shell/rail-mode'
import { settleAddress } from '@/shared/utils/settle-address'

interface UseSessionUrlOptions {
  isAuthenticated: boolean
}

const NEW_CHAT_PARAM = 'new'

const replaceUrlWithoutServerRender = (pathname: string, params: URLSearchParams): void => {
  params.delete(NEW_CHAT_PARAM)
  const query = params.toString()
  settleAddress(() => window.history.replaceState(null, '', query ? `${pathname}?${query}` : pathname))
}

interface UseSessionUrlReturn {
  updateSessionUrl: (sessionId: string | null) => void
  clearSessionUrl: () => void
  addressSettled: boolean
}

function openOnThisSide(state: Parameters<typeof openOnSide>[0] & { projectId?: string | null }): string | null {
  return openOnSide(state, state.projectId)
}

function rememberedOnThisSide(state: Parameters<typeof rememberedOnSide>[0] & { projectId?: string | null }): string | null {
  return rememberedOnSide(state, state.projectId)
}

export function useSessionUrl({ isAuthenticated }: UseSessionUrlOptions): UseSessionUrlReturn {
  const pathname = usePathname() ?? '/'
  const searchParams = useSearchParams()

  const pageSide = chatSideOf(pathname)
  const linkedId = searchParams?.get('session') ?? null
  const { currentConversationId, currentUserId, conversationIds, linked } =
    useChatStore(
      useShallow((s) => ({
        currentConversationId: s.currentConversation?.id,
        currentUserId: s.currentUserId,
        conversationIds: s.conversations.map((c) => c.id).join('\n'),
        linked: linkedId ? linkedSession(s, pageSide, linkedId) : null,
      })),
    )
  const scope = useChatStore((s) => s.projectId)
  const scopeIsThePage = pageSide === undefined || (scope ?? null) === pageSide
  const selectConversation = useChatStore((s) => s.selectConversation)
  const openHere = useChatStore(openOnThisSide)
  const rememberedHere = useChatStore(rememberedOnThisSide)
  const getUserConversations = useChatStore((s) => s.getUserConversations)

  const [initialSyncDone, setInitialSyncDone] = useState(false)
  const seenConversationId = useRef(currentConversationId)
  const newChatRequested = searchParams?.has(NEW_CHAT_PARAM) ?? false

  useEffect(() => {
    if (!isAuthenticated || !currentUserId || !searchParams || !pathname || initialSyncDone)
      return
    if (newChatRequested) {
      setInitialSyncDone(true)
      return
    }
    if (!scopeIsThePage) return

    const sessionId = searchParams.get('session')
    if (!sessionId) {
      const resumeId = openHere ?? rememberedHere ?? resumableSessionId(getUserConversations())
      if (resumeId) {
        selectConversation(resumeId)
        const params = new URLSearchParams(searchParams.toString())
        params.set('session', resumeId)
        replaceUrlWithoutServerRender(pathname, params)
      }
      setInitialSyncDone(true)
      return
    }

    const userConversations = getUserConversations()
    const sessionExists = userConversations.some((c) => c.id === sessionId)

    if (sessionExists) {
      selectConversation(sessionId)
    } else if (currentConversationId !== sessionId) {
      if (linked !== 'gone') return
      const newParams = new URLSearchParams(searchParams.toString())
      newParams.delete('session')
      replaceUrlWithoutServerRender(pathname, newParams)
    }

    setInitialSyncDone(true)
  }, [
    initialSyncDone,
    isAuthenticated,
    currentUserId,
    searchParams,
    pathname,
    selectConversation,
    getUserConversations,
    conversationIds,
    currentConversationId,
    linked,
    scopeIsThePage,
    newChatRequested,
  ])

  useEffect(() => {
    if (!isAuthenticated || !currentUserId || !searchParams || !pathname || !initialSyncDone)
      return
    if (newChatRequested || !scopeIsThePage) return

    const urlSessionId = searchParams.get('session')
    const currentSessionId = currentConversationId
    const conversationChanged = seenConversationId.current !== currentSessionId
    seenConversationId.current = currentSessionId
    if (urlSessionId && !conversationChanged) return

    if (currentSessionId && currentSessionId !== urlSessionId) {
      const newParams = new URLSearchParams(searchParams.toString())
      newParams.set('session', currentSessionId)
      replaceUrlWithoutServerRender(pathname, newParams)
    } else if (!currentSessionId && urlSessionId) {
      const newParams = new URLSearchParams(searchParams.toString())
      newParams.delete('session')
      replaceUrlWithoutServerRender(pathname, newParams)
    }
  }, [isAuthenticated, currentUserId, currentConversationId, searchParams, pathname, scopeIsThePage, initialSyncDone, newChatRequested])

  const updateSessionUrl = useCallback(
    (sessionId: string | null) => {
      setInitialSyncDone(true)
      if (!pathname) return
      const newParams = new URLSearchParams(searchParams?.toString() ?? '')
      if (sessionId) {
        newParams.set('session', sessionId)
      } else {
        newParams.delete('session')
      }
      replaceUrlWithoutServerRender(pathname, newParams)
    },
    [searchParams, pathname]
  )

  const clearSessionUrl = useCallback(() => {
    updateSessionUrl(null)
  }, [updateSessionUrl])

  return {
    updateSessionUrl,
    clearSessionUrl,
    addressSettled: initialSyncDone,
  }
}
