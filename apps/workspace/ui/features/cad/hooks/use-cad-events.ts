'use client'

import { useEffect, useRef } from 'react'
import { useAuth } from '@/adapters/auth'
import { useChannel } from '@/features/realtime/use-channel'
import { cadChannelKey, type CadEvent } from '@/lib/cad/live-events'
import { parseCadEvent } from '../lib/client'
import { useCadClient } from './client-context'

/** `onBack` runs when the line returns: what happened while it was down was never announced. */
export function useCadEvents(onEvent: (event: CadEvent) => void, onBack: () => void): void {
  const { user } = useAuth()
  const { live } = useCadClient()
  const userId = user?.id ?? null
  const { status } = useChannel(userId ? cadChannelKey(userId) : null, {
    enabled: live && userId !== null,
    parse: (event) => parseCadEvent(event) as (CadEvent & { peerId?: never }) | null,
    onEvent,
  })
  const back = useRef(onBack)
  back.current = onBack
  const dropped = useRef(false)
  useEffect(() => {
    if (status === 'offline') dropped.current = true
    if (status !== 'live' || !dropped.current) return
    dropped.current = false
    back.current()
  }, [status])
}
