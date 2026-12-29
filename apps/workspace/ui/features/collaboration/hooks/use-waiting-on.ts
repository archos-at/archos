'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { inboxClient, type InboxClient } from '@/lib/inbox/client'
import type { WaitingOnView } from '@/lib/inbox/types'
import { localCalendarDay } from '@/lib/format'
import { useLiveEvents } from './use-live-events'

export interface UseWaitingOnResult {
  waiting: WaitingOnView[]
  loading: boolean
  failed: boolean
  refresh: () => void | Promise<void>
  remind: (entry: WaitingOnView) => void
}

/** What the reader asked of others. An answer arrives as news of their own, which is when it is read again. */
export function useWaitingOn(client: Pick<InboxClient, 'waitingOn' | 'remind'> = inboxClient): UseWaitingOnResult {
  const t = useTranslations(collaborationCopy)
  const [waiting, setWaiting] = useState<WaitingOnView[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  const refresh = useCallback(async (): Promise<void> => {
    try {
      setWaiting((await client.waitingOn()).waiting)
      setFailed(false)
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }, [client])

  useEffect(() => {
    void refresh()
  }, [refresh])
  useLiveEvents({
    enabled: true,
    onEvent: (event) => {
      if (event.kind === 'inbox.changed') void refresh()
    },
    onRefresh: () => void refresh(),
  })

  const remind = useCallback(
    (entry: WaitingOnView): void => {
      setWaiting((current) => current.map((one) => (one.id === entry.id ? { ...one, canRemind: false, remindedOn: localCalendarDay() } : one)))
      client.remind(entry.id).then(
        () => toast(t('inbox.waitingOn.reminded', { who: namesOf(entry, t('inbox.unknownActor')) })),
        () => {
          toast.error(t('inbox.waitingOn.remindFailed'))
          void refresh()
        }
      )
    },
    [client, refresh, t]
  )

  return { waiting, loading, failed, refresh, remind }
}

export const namesOf = (entry: WaitingOnView, unknown: string): string => entry.people.map((person) => person.name ?? unknown).join(', ')
