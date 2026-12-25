import { useEffect } from 'react'
import { toast } from 'sonner'
import { useAuth } from '@/adapters/auth'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { restoreUnsaved } from '../lib/unsaved-chats'
import { startSavingChats } from '../save-chats'

export function useUnsavedChats(): void {
  const { authRequired, user, organizationId } = useAuth()
  const t = useTranslations(chatCopy)
  const userId = authRequired ? user?.id : undefined

  useEffect(() => {
    const stopReading = userId ? restoreUnsaved({ userId, organizationId: organizationId ?? null }) : null
    const stopSaving = startSavingChats(() => toast.info(t('connection.chatDeleted')))
    return () => {
      stopSaving()
      stopReading?.()
    }
  }, [userId, organizationId, t])
}
