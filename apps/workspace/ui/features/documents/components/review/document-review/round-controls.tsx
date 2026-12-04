'use client'

import { useState, type JSX, type ReactNode } from 'react'
import type { AnnotationView } from '@/lib/annotations/types'
import type { DocumentReview } from '../../../hooks/use-document-review'
import { StartReviewDialog } from '../start-review-dialog'
import { ReviewKey, useReviewKey } from './review-key'

/** The round's controls around the sheet: the key at the end of the pill, and the dialog that starts or edits the round. */
export function useRoundControls({
  review,
  annotations,
  active,
  subtitle,
}: {
  review: DocumentReview
  annotations: readonly AnnotationView[]
  active: boolean
  subtitle: string
}): { toggleKey: () => void; withKey: (lead: JSX.Element) => JSX.Element; onInvite: (() => void) | undefined; dialog: ReactNode } {
  const [starting, setStarting] = useState(false)
  const key = useReviewKey(active && review.round.loaded, review.round.review?.id ?? null)
  const self = review.room.self
  return {
    toggleKey: key.toggle,
    withKey: (lead) => (
      <>
        {lead}
        <ReviewKey annotations={annotations} round={review.round.review} me={review.me} open={key.open} onOpenChange={key.setOpen} />
      </>
    ),
    onInvite: review.canAnnotate && review.round.loaded ? () => setStarting(true) : undefined,
    dialog: (
      <StartReviewDialog
        open={starting}
        onOpenChange={setStarting}
        documentId={review.documentId}
        subtitle={subtitle}
        round={review.round}
        me={self ? { userId: self.userId, name: self.name } : review.me ? { userId: review.me, name: review.me } : null}
      />
    ),
  }
}
