'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { alignByPoints, compareAgain as askAgain, readRevisionChanges } from '@/lib/drawing-reviews/client'
import type { AlignByPointsRequest, RevisionChangesResponse } from '@/lib/drawing-reviews/changes-wire'
import { changesState, type ChangesState } from '../lib/revision-changes'
import type { useDocumentRoom } from './use-document-room'

type Room = Pick<ReturnType<typeof useDocumentRoom>, 'onAnnotationsChanged' | 'peerId'>

export const PENDING_READ_MS = 5000
export const PENDING_WAIT_MS = 200_000
export const ENDING_READ_MS = 1500

/** The newest revision against the one before it (ADR-0218): how they were aligned, what the revision answered, and the lens. */
export function useRevisionChanges({ documentId, enabled, room }: { documentId: string; enabled: boolean; room: Room }) {
  const [read, setRead] = useState<{ documentId: string; changes: RevisionChangesResponse } | null>(null)
  const [awaited, setAwaited] = useState<string | null>(null)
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
    if (mine === tickets.current.get(documentId) && shown.current === documentId) {
      setRead({ documentId, changes })
      if (changes.status === 'reading' || changes.status === 'comparing') setAwaited(documentId)
    }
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
  const state: ChangesState = !changes ? 'none' : changes.status === 'comparing' ? 'pending' : changesState(changes.comparisons)
  const reading = changes?.status === 'reading'
  const ending = state === 'pending' && (changes?.comparisons.length ?? 0) > 0
  const [gaveUp, setGaveUp] = useState<string | null>(null)
  const waitedFor = (awaited === documentId && state === 'none') || state === 'pending'
  const overdue = gaveUp === documentId && waitedFor && !reading
  const awaiting = awaited === documentId && state === 'none' && !overdue
  const awaitComparison = useCallback(() => {
    setAwaited(documentId)
    setGaveUp(null)
    void refresh().catch(() => {})
  }, [documentId, refresh])

  useEffect(() => {
    if (!enabled || overdue || (state !== 'pending' && !awaiting)) return
    let waited = 0
    const every = ending ? ENDING_READ_MS : PENDING_READ_MS
    const timer = setInterval(() => {
      waited += every
      if (reading || waited < PENDING_WAIT_MS) {
        void refresh().catch(() => {})
        return
      }
      clearInterval(timer)
      setGaveUp(documentId)
    }, every)
    return () => clearInterval(timer)
  }, [enabled, overdue, state, awaiting, reading, ending, documentId, refresh])

  const lensOn = state === 'aligned' && (lens?.documentId === documentId ? lens.on : true)
  const toggleLens = useCallback(() => setLens({ documentId, on: !lensOn }), [documentId, lensOn])

  const align = useCallback(
    async (input: AlignByPointsRequest) => {
      await alignByPoints(documentId, input, { peerId: room.peerId })
      await refresh()
    },
    [documentId, room.peerId, refresh]
  )

  const compareAgain = useCallback(async () => {
    await askAgain(documentId, { peerId: room.peerId })
    awaitComparison()
  }, [documentId, room.peerId, awaitComparison])

  return { changes, state, reading, compareAgain, awaiting, overdue, awaitComparison, lensOn, toggleLens, align, refresh }
}

export type RevisionChanges = ReturnType<typeof useRevisionChanges>
