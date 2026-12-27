import { useEffect } from 'react'
import { useAuth } from '@/adapters/auth'
import { holdsUnsent } from '../lib/unsent-store'

/** What was written on a page in a tab that is closed now, and never reached the server, is sent as soon as the app is open again. */
export function useUnsentPages(): void {
  const { authRequired, user, organizationId } = useAuth()
  const userId = authRequired ? user?.id : undefined
  useEffect(() => {
    if (!userId || !holdsUnsent()) return
    void import('../lib/unsent-pages').then(({ sendUnsentOf }) => sendUnsentOf({ userId, organizationId: organizationId ?? null })).catch(() => undefined)
  }, [userId, organizationId])
}
