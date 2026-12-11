'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { alignByPoints, readRevisionChanges } from '@/lib/drawing-reviews/client'
import type { AlignByPointsRequest, RevisionChangesResponse } from '@/lib/drawing-reviews/changes-wire'
import { changesState, type ChangesState } from '../lib/revision-changes'
import type { useDocumentRoom } from './use-document-room'

type Room = Pick<ReturnType<typeof useDocumentRoom>, 'onAnnotationsChanged' | 'peerId'>

const PENDING_READ_MS = 5000
const PENDING_READS = 24

/** The newest revision against the one before it (ADR-0215): how they were aligned, what the revision answered, and the lens. */
export function useRevisionChanges({ documentId, enabled, room }: { documentId: string; enabled: boolean; room: Room }) {
  const [read, setRead] = useState<{ documentId: string; changes: RevisionChangesResponse } | null>(null)
  const [lens, setLens] = useState<{ documentId: string; on: boolean } | null>(null)
  const ticket = useRef(0)

  const refresh = useCallback(async () => {
    const mine = ++ticket.current
    const changes = await readRevisionChanges(documentId)
    if (mine === ticket.current) setRead({ documentId, changes })
    return changes
  }, [documentId])

  useEffect(() => {
    if (!enabled) return
    setRead(null)
    void refresh().catch(() => {})
  }, [enabled, refresh])

  const { onAnnotationsChanged } = room
  useEffect(() => {
    if (!enabled) return
    let timer: ReturnType<typeof setTimeout> | null = null
    const unsubscribe = onAnnotationsChanged(() => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => void refresh().catch(() => {}), 300)
    })
    return () => {
      unsubscribe()
      if (timer) clearTimeout(timer)
    }
  }, [enabled, onAnnotationsChanged, refresh])

  const changes = read?.documentId === documentId ? read.changes : null
  const state: ChangesState = changes ? changesState(changes.comparisons) : 'none'
  const [awaited, setAwaited] = useState<string | null>(null)
  const awaiting = awaited === documentId && state === 'none'
  const awaitComparison = useCallback(() => {
    setAwaited(documentId)
    void refresh().catch(() => {})
  }, [documentId, refresh])

  useEffect(() => {
    if (!enabled || (state !== 'pending' && !awaiting)) return
    let reads = 0
    const timer = setInterval(() => {
      reads += 1
      if (reads > PENDING_READS) clearInterval(timer)
      else void refresh().catch(() => {})
    }, PENDING_READ_MS)
    return () => clearInterval(timer)
  }, [enabled, state, awaiting, refresh])

  const lensOn = state === 'aligned' && (lens?.documentId === documentId ? lens.on : true)
  const toggleLens = useCallback(() => setLens({ documentId, on: !lensOn }), [documentId, lensOn])

  const align = useCallback(
    async (input: AlignByPointsRequest) => {
      await alignByPoints(documentId, input, { peerId: room.peerId })
      await refresh()
    },
    [documentId, room.peerId, refresh]
  )

  return { changes, state, awaiting, awaitComparison, lensOn, toggleLens, align, refresh }
}

export type RevisionChanges = ReturnType<typeof useRevisionChanges>
