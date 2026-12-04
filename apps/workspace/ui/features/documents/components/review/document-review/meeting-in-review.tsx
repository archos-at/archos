'use client'

import { useState, type ReactNode } from 'react'
import type { AnnotationView } from '@/lib/annotations/types'
import type { WalkTarget } from '@/lib/review-meetings/walk'
import type { DocumentReview } from '../../../hooks/use-document-review'
import { minutesPageHref } from '../../../lib/minutes-href'
import { reviewFilesHref } from '../../../lib/open-review'
import { MeetingBar } from '../meeting/meeting-bar'
import { MeetingPeople, MeetingStatus } from '../meeting/meeting-header'
import { MeetingRecord } from '../meeting/meeting-record'
import { StartMeetingDialog } from '../meeting/start-meeting-dialog'
import type { ReviewMeetingActions } from '../review-panel-foot'
import type { OpenMark } from '../review-panel'

export interface MeetingInReview {
  walking: boolean
  stepByKey: (key: 'j' | 'k') => void
  bar: ReactNode
  cardBlock: (annotation: AnnotationView) => ReactNode
  header: { status: ReactNode; people: ReactNode } | null
  dialog: ReactNode
  panel: ReviewMeetingActions
  minutesOf: (reviewId: string) => { day: string; open: () => void } | null
}

const here = () => `${window.location.pathname}${window.location.search}`

export function useMeetingInReview(review: DocumentReview, { projectId, open }: { projectId: string | null; open: OpenMark }): MeetingInReview {
  const [starting, setStarting] = useState(false)
  const { meeting, meetingWalk: walk, documentId } = review
  const running = meeting.meeting
  const openMinutes = () => window.location.assign(minutesPageHref(documentId, { back: here() }))

  const step = (target: WalkTarget, byKeyboard = false) => {
    if (target.documentId !== documentId) {
      if (projectId) window.location.assign(reviewFilesHref(projectId, target, { back: here() }))
      return
    }
    const next = review.annotations.find((annotation) => annotation.id === target.annotationId)
    if (next) open(next, byKeyboard)
  }
  const next = walk?.next ?? null
  const minutesOf = (reviewId: string) => {
    const kept = review.canMeet ? meeting.minutesOfReview(reviewId) : null
    return kept ? { day: kept.day, open: () => window.location.assign(minutesPageHref(documentId, { minutesId: kept.id, back: here() })) } : null
  }

  return {
    walking: walk !== null,
    stepByKey: (key) => {
      const target = key === 'j' ? walk?.next : walk?.previous
      if (target) step(target, true)
    },
    bar: walk ? <MeetingBar walk={walk} onStep={(target) => step(target)} onCreateMinutes={review.canMeet ? openMinutes : undefined} /> : null,
    cardBlock: (annotation) =>
      running ? (
        <MeetingRecord meeting={meeting} annotation={annotation} me={review.me} onNext={next ? () => step(next) : undefined} />
      ) : null,
    header: running ? { status: <MeetingStatus meeting={running} />, people: <MeetingPeople meeting={meeting} /> } : null,
    dialog: <StartMeetingDialog open={starting} onOpenChange={setStarting} documentId={documentId} me={review.me} meeting={meeting} />,
    panel: {
      onStartMeeting: review.canMeet && !running ? () => setStarting(true) : undefined,
      onCreateMinutes: review.canMeet ? openMinutes : undefined,
      minutes: review.round.review?.closedAt ? minutesOf(review.round.review.id) : null,
    },
    minutesOf,
  }
}
