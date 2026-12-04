'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  changeReview,
  noteChanges,
  readReview,
  remindHolder,
  respondToReview,
  sendDone,
  startReview,
  visitReview,
} from '@/lib/drawing-reviews/client'
import type { BulkGroup } from '@/lib/drawing-reviews/changes-wire'
import type { ReviewResponseRequest, ReviewView, StartReviewRequest, UpdateReviewRequest } from '@/lib/drawing-reviews/wire'
import type { useDocumentRoom } from './use-document-room'

type Room = Pick<ReturnType<typeof useDocumentRoom>, 'onAnnotationsChanged' | 'peerId'>

interface Round {
  documentId: string
  review: ReviewView | null
  previousVisitAt: string | null
}

/** The review round of one sheet (ADR-0210): who is in it, by when, and when the reader was here before. */
export function useReviewRound({
  documentId,
  enabled,
  room,
  afterItems,
}: {
  documentId: string
  enabled: boolean
  room: Room
  /** Reads the items again after a write that moved several at once. */
  afterItems: () => Promise<unknown>
}) {
  const [round, setRound] = useState<Round | null>(null)
  const ticket = useRef(0)

  const read = useCallback(async () => {
    const mine = ++ticket.current
    const result = await readReview(documentId)
    if (mine === ticket.current) setRound({ documentId, ...result })
  }, [documentId])

  useEffect(() => {
    if (!enabled) return
    setRound(null)
    void visitReview(documentId)
      .catch(() => null)
      .then(() => read())
      .catch(() => {})
  }, [enabled, documentId, read])

  const { onAnnotationsChanged, peerId } = room
  useEffect(() => {
    if (!enabled) return
    let timer: ReturnType<typeof setTimeout> | null = null
    const unsubscribe = onAnnotationsChanged((event) => {
      if (event.actor.peerId && event.actor.peerId === peerId) return
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => void read().catch(() => {}), 150)
    })
    return () => {
      unsubscribe()
      if (timer) clearTimeout(timer)
    }
  }, [enabled, onAnnotationsChanged, peerId, read])

  const current = round?.documentId === documentId ? round : null
  const review = current?.review ?? null
  const keep = useCallback((next: ReviewView) => setRound((was) => ({ documentId, review: next, previousVisitAt: was?.previousVisitAt ?? null })), [documentId])

  const start = useCallback(
    async (input: StartReviewRequest) => keep(await startReview(documentId, input, { peerId })),
    [documentId, peerId, keep]
  )
  const change = useCallback(
    async (input: UpdateReviewRequest) => keep(await changeReview(documentId, input, { peerId })),
    [documentId, peerId, keep]
  )
  const close = useCallback(() => change({ close: true }), [change])
  const respond = useCallback(
    async (input: ReviewResponseRequest) => keep(await respondToReview(documentId, input, { peerId })),
    [documentId, peerId, keep]
  )
  const send = useCallback(
    async (to: string) => {
      const { sent } = await sendDone(documentId, to, { peerId })
      if (sent.length > 0) await afterItems().catch(() => {})
      return sent
    },
    [documentId, peerId, afterItems]
  )
  const note = useCallback(
    async (annotationIds: readonly string[], bulk = false, group?: BulkGroup) => {
      const result = await noteChanges(documentId, { annotationIds: [...annotationIds], bulk, ...(group ? { group } : {}) }, { peerId })
      if (result.noted.length > 0) await afterItems().catch(() => {})
      return result
    },
    [documentId, peerId, afterItems]
  )
  const remind = useCallback((annotationId: string) => remindHolder(documentId, annotationId, { peerId }), [documentId, peerId])

  return useMemo(
    () => ({
      loaded: current !== null,
      review,
      open: review !== null && review.closedAt === null,
      previousVisitAt: current?.previousVisitAt ?? null,
      reload: read,
      start,
      change,
      close,
      respond,
      send,
      note,
      remind,
    }),
    [current, review, read, start, change, close, respond, send, note, remind]
  )
}

export type ReviewRound = ReturnType<typeof useReviewRound>
