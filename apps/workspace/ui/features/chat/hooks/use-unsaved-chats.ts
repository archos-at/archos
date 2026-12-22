import { useEffect } from 'react'
import { useAuth } from '@/adapters/auth'
import { subscribeToSignInWait, signInWait } from '@/shared/session/sign-in-wait'
import { restoreUnsaved, unsavedChat, unsavedChatIds } from '../lib/unsaved-chats'
import { useChatStore } from '../store'

function saveWhatWasRefused(): void {
  if (signInWait() !== 'none') return
  for (const id of unsavedChatIds()) if (unsavedChat(id)?.refused) void useChatStore.getState()._saveChat(id)
}

export function useUnsavedChats(): void {
  const { authRequired, user, organizationId } = useAuth()
  const userId = authRequired ? user?.id : undefined

  useEffect(() => {
    if (!userId) return
    const stop = restoreUnsaved({ userId, organizationId: organizationId ?? null })
    for (const id of unsavedChatIds()) void useChatStore.getState()._saveChat(id)
    return stop
  }, [userId, organizationId])

  useEffect(() => {
    window.addEventListener('online', saveWhatWasRefused)
    window.addEventListener('focus', saveWhatWasRefused)
    const unsubscribe = subscribeToSignInWait(saveWhatWasRefused)
    return () => {
      window.removeEventListener('online', saveWhatWasRefused)
      window.removeEventListener('focus', saveWhatWasRefused)
      unsubscribe()
    }
  }, [])
}
