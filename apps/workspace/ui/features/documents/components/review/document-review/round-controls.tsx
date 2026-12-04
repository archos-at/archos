'use client'

import { useState, type JSX, type ReactNode } from 'react'
import type { AnnotationView } from '@/lib/annotations/types'
import type { DocumentReview } from '../../../hooks/use-document-review'
import { GuestInvitePanel } from '@/features/guest-review/components/guest-invite'
import { useGuestAccess } from '@/features/guest-review/components/guest-access'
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
}): { toggleKey: () => void; withKey: (lead: JSX.Element) => JSX.Element; keyButton: JSX.Element; onInvite: (() => void) | undefined; dialog: ReactNode } {
  const [starting, setStarting] = useState(false)
  const key = useReviewKey(active && review.round.loaded, review.round.review?.id ?? null)
  const self = review.room.self
  const guest = useGuestAccess()
  const keyButton = <ReviewKey annotations={annotations} round={review.round.review} me={review.me} open={key.open} onOpenChange={key.setOpen} />
  return {
    toggleKey: key.toggle,
    withKey: (lead) => (
      <>
        {lead}
        {keyButton}
      </>
    ),
    keyButton,
    onInvite: !guest && review.canInvite && review.round.loaded ? () => setStarting(true) : undefined,
    dialog: guest ? null : (
      <StartReviewDialog
        open={starting}
        onOpenChange={setStarting}
        documentId={review.documentId}
        subtitle={subtitle}
        round={review.round}
        me={self ? { userId: self.userId, name: self.name } : review.me ? { userId: review.me, name: review.me } : null}
        invite={(add) => <GuestInvitePanel documentId={review.documentId} onInvited={add} />}
      />
    ),
  }
}
