import { useEffect } from 'react'
import { useAuth } from '@/adapters/auth'
import { restoreUnsaved } from '../lib/unsaved-chats'
import { startSavingChats } from '../save-chats'

export function useUnsavedChats(): void {
  const { authRequired, user, organizationId } = useAuth()
  const userId = authRequired ? user?.id : undefined

  useEffect(() => {
    const stopReading = userId ? restoreUnsaved({ userId, organizationId: organizationId ?? null }) : null
    const stopSaving = startSavingChats()
    return () => {
      stopSaving()
      stopReading?.()
    }
  }, [userId, organizationId])
}
