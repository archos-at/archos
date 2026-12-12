'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { alignByPoints, readRevisionChanges } from '@/lib/drawing-reviews/client'
import type { AlignByPointsRequest, RevisionChangesResponse } from '@/lib/drawing-reviews/changes-wire'
import { changesState, type ChangesState } from '../lib/revision-changes'
import type { useDocumentRoom } from './use-document-room'

type Room = Pick<ReturnType<typeof useDocumentRoom>, 'onAnnotationsChanged' | 'peerId'>

export const PENDING_READ_MS = 5000
export const PENDING_WAIT_MS = 200_000

/** The newest revision against the one before it (ADR-0215): how they were aligned, what the revision answered, and the lens. */
export function useRevisionChanges({ documentId, enabled, room }: { documentId: string; enabled: boolean; room: Room }) {
  const [read, setRead] = useState<{ documentId: string; changes: RevisionChangesResponse } | null>(null)
  const [lens, setLens] = useState<{ documentId: string; on: boolean } | null>(null)
  const tickets = useRef(new Map<string, number>())
  const shown = useRef(documentId)
  useEffect(() => {
    shown.current = documentId
  }, [documentId])

  const refresh = useCallback(async () => {
    const mine = (tickets.current.get(documentId) ?? 0) + 1
    tickets.current.set(documentId, mine)
    const changes = await readRevisionChanges(documentId)
    if (mine === tickets.current.get(documentId) && shown.current === documentId) setRead({ documentId, changes })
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
  const [gaveUp, setGaveUp] = useState<string | null>(null)
  const waitedFor = (awaited === documentId && state === 'none') || state === 'pending'
  const overdue = gaveUp === documentId && waitedFor
  const awaiting = awaited === documentId && state === 'none' && !overdue
  const awaitComparison = useCallback(() => {
    setAwaited(documentId)
    setGaveUp(null)
    void refresh().catch(() => {})
  }, [documentId, refresh])

  useEffect(() => {
    if (!enabled || overdue || (state !== 'pending' && !awaiting)) return
    let waited = 0
    const timer = setInterval(() => {
      waited += PENDING_READ_MS
      if (waited < PENDING_WAIT_MS) {
        void refresh().catch(() => {})
        return
      }
      clearInterval(timer)
      setGaveUp(documentId)
    }, PENDING_READ_MS)
    return () => clearInterval(timer)
  }, [enabled, overdue, state, awaiting, documentId, refresh])

  const lensOn = state === 'aligned' && (lens?.documentId === documentId ? lens.on : true)
  const toggleLens = useCallback(() => setLens({ documentId, on: !lensOn }), [documentId, lensOn])

  const align = useCallback(
    async (input: AlignByPointsRequest) => {
      await alignByPoints(documentId, input, { peerId: room.peerId })
      await refresh()
    },
    [documentId, room.peerId, refresh]
  )

  return { changes, state, awaiting, overdue, awaitComparison, lensOn, toggleLens, align, refresh }
}

export type RevisionChanges = ReturnType<typeof useRevisionChanges>
