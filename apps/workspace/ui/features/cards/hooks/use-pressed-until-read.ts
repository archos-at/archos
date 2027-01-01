'use client'

import { useEffect, useRef, useState } from 'react'
import type { ProposedChangeKind } from '@/lib/proposals/types'
import type { ServerProposal } from './use-server-proposal'

const READ_WITHIN_MS = 1_000

/** Between the yes and what it did lies one more read: the button stays pressed for it, so no state flashes by in between. */
export function usePressedUntilRead<K extends ProposedChangeKind>(server: ServerProposal<K>, isRead: boolean): ServerProposal<K> {
  const pressed = useRef<ServerProposal<K> | null>(null)
  const [isLate, setLate] = useState(false)
  useEffect(() => {
    if (server.busy?.action === 'apply') pressed.current = server
  }, [server])
  const waits = server.proposal?.status === 'applied' && !isRead
  useEffect(() => {
    if (!waits) return
    const timer = setTimeout(() => setLate(true), READ_WITHIN_MS)
    return () => clearTimeout(timer)
  }, [waits])
  const held = waits && !isLate ? pressed.current : null
  return held ? { ...server, proposal: held.proposal, busy: held.busy } : server
}
