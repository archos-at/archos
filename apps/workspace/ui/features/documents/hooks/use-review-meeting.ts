'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AnnotationView } from '@/lib/annotations/types'
import { isMeasurement } from '@/lib/annotations/types'
import { changeMeeting, readMeeting, readMeetingProposal, recordItem, startMeeting } from '@/lib/review-meetings/client'
import { itemTitle } from '@/lib/review-meetings/minutes'
import { hidesOfficeOnly, isOfficeOnly, walkOf, type Walk } from '@/lib/review-meetings/walk'
import type {
  DocumentMeetingResponse,
  MeetingRecordView,
  MinutesSummary,
  RecordItemRequest,
  StartMeetingRequest,
  WalkSheet,
} from '@/lib/review-meetings/wire'
import type { useDocumentRoom } from './use-document-room'
import { useReadOnReturn } from './use-read-on-return'

type Room = Pick<ReturnType<typeof useDocumentRoom>, 'onAnnotationsChanged' | 'peerId' | 'status'>

interface Held {
  documentId: string
  response: DocumentMeetingResponse
}

type Recorded = Pick<AnnotationView, 'id' | 'status' | 'assigneeUserId'> & Partial<Pick<AnnotationView, 'doneAt' | 'sentAt'>>

export function recordedLine(annotation: Recorded, record: MeetingRecordView | undefined): MeetingRecordView | null {
  if (!record || record.closed || !record.decision) return null
  if (annotation.status !== 'open' || annotation.doneAt || annotation.sentAt) return null
  return annotation.assigneeUserId === record.assigneeId ? record : null
}

const walkable = (annotation: Pick<AnnotationView, 'status' | 'shape' | 'kind'>) =>
  (annotation.status === 'open' || annotation.status === 'proposed') && !isMeasurement(annotation) && annotation.kind !== 'change'

export function liveSheets(sheets: readonly WalkSheet[], documentId: string, annotations: readonly AnnotationView[]): WalkSheet[] {
  return sheets.map((sheet) =>
    sheet.documentId !== documentId
      ? sheet
      : {
          ...sheet,
          items: annotations
            .filter((annotation) => annotation.documentId === documentId && walkable(annotation))
            .map((annotation) => ({
              annotationId: annotation.id,
              number: annotation.number,
              title: itemTitle(annotation),
              officeOnly: isOfficeOnly(annotation),
            })),
        }
  )
}

interface Reads {
  documentId: string
  sent: number
  answered: number
  pending: number
}

const freshReads = (documentId: string): Reads => ({ documentId, sent: 0, answered: 0, pending: 0 })

export function useReviewMeeting({
  documentId,
  enabled,
  room,
  afterItems,
}: {
  documentId: string
  enabled: boolean
  room: Room
  afterItems: () => Promise<unknown>
}) {
  const [held, setHeld] = useState<Held | null>(null)
  const [unreadFor, setUnreadFor] = useState<string | null>(null)
  const reads = useRef<Reads>(freshReads(documentId))

  const read = useCallback(async () => {
    const these = reads.current
    if (these.documentId !== documentId) return
    const mine = ++these.sent
    these.pending += 1
    try {
      const response = await readMeeting(documentId)
      if (these !== reads.current || mine <= these.answered) return
      these.answered = mine
      setHeld({ documentId, response })
    } catch (error) {
      if (these === reads.current && these.answered === 0 && these.pending === 1) setUnreadFor(documentId)
      throw error
    } finally {
      these.pending -= 1
    }
  }, [documentId])

  useEffect(() => {
    reads.current = freshReads(documentId)
    setHeld(null)
    setUnreadFor(null)
    if (enabled) void read().catch(() => {})
  }, [enabled, documentId, read])

  const outdateReads = useCallback(() => {
    const these = reads.current
    if (these.documentId === documentId && these.answered > 0) these.answered = these.sent
  }, [documentId])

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
  useReadOnReturn(enabled, room.status, read)

  const current = held?.documentId === documentId ? held.response : null
  const meeting = current?.meeting ?? null
  const records = current?.records
  const minutes = current?.minutes
  const hiding = meeting !== null && hidesOfficeOnly(meeting.people)
  const settling = enabled && current === null && unreadFor !== documentId
  const keepMeeting = useCallback(
    (next: DocumentMeetingResponse['meeting']) => {
      outdateReads()
      setHeld((was) => (was?.documentId === documentId ? { documentId, response: { ...was.response, meeting: next } } : was))
      return read().catch(() => {})
    },
    [documentId, outdateReads, read]
  )

  const proposal = useCallback(() => readMeetingProposal(documentId), [documentId])
  const start = useCallback(
    async (input: StartMeetingRequest) => {
      void keepMeeting(await startMeeting(documentId, input, { peerId }))
    },
    [documentId, peerId, keepMeeting]
  )
  const setPresent = useCallback(
    async (present: readonly string[]) => {
      void keepMeeting(await changeMeeting(documentId, { present: [...present] }, { peerId }))
    },
    [documentId, peerId, keepMeeting]
  )
  const end = useCallback(async () => {
    await changeMeeting(documentId, { end: true }, { peerId })
    await keepMeeting(null)
  }, [documentId, peerId, keepMeeting])
  const record = useCallback(
    async (input: RecordItemRequest) => {
      const recorded = await recordItem(documentId, input, { peerId })
      setHeld((was) =>
        was?.documentId === documentId
          ? {
              documentId,
              response: {
                ...was.response,
                records: [recorded, ...was.response.records.filter((row) => row.annotationId !== recorded.annotationId)],
              },
            }
          : was
      )
      void read().catch(() => {})
      await afterItems().catch(() => {})
      return recorded
    },
    [documentId, peerId, afterItems, read]
  )

  const byItem = useMemo(() => new Map((records ?? []).map((row) => [row.annotationId, row])), [records])
  const shows = useCallback(
    (annotation: Pick<AnnotationView, 'sharedWith' | 'createdBy' | 'assigneeUserId'>) => !hiding || !isOfficeOnly(annotation),
    [hiding]
  )
  const walk = useCallback(
    (annotations: readonly AnnotationView[], selectedId: string | null): Walk | null =>
      meeting ? walkOf(liveSheets(meeting.sheets, documentId, annotations), { documentId, annotationId: selectedId }, hiding) : null,
    [meeting, documentId, hiding]
  )
  const recordOf = useCallback((annotationId: string) => byItem.get(annotationId) ?? null, [byItem])
  const lineOf = useCallback((annotation: Recorded) => recordedLine(annotation, byItem.get(annotation.id)), [byItem])
  const minutesOfReview = useCallback(
    (reviewId: string): MinutesSummary | null => (minutes ?? []).find((row) => row.reviewId === reviewId) ?? null,
    [minutes]
  )

  return useMemo(
    () => ({
      loaded: current !== null,
      meeting,
      hiding,
      settling,
      lastMinutes: minutes?.[0] ?? null,
      minutes: minutes ?? [],
      reload: read,
      proposal,
      start,
      setPresent,
      end,
      record,
      shows,
      walk,
      recordOf,
      lineOf,
      minutesOfReview,
    }),
    [current, meeting, hiding, settling, minutes, read, proposal, start, setPresent, end, record, shows, walk, recordOf, lineOf, minutesOfReview]
  )
}

export type ReviewMeeting = ReturnType<typeof useReviewMeeting>
