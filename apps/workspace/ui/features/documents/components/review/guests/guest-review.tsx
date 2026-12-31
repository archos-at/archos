'use client'

import { useEffect, useLayoutEffect, useMemo, useState, type JSX, type ReactNode } from 'react'
import type { GuestSessionView } from '@/lib/guest-review/wire'
import { DocumentReviewMode } from '../document-review'
import { useDocumentReview } from '../../../hooks/use-document-review'
import { useReadOnReturn } from '../../../hooks/use-read-on-return'
import { firstItemOpened, firstWaitingOn, rememberFirstItemOpened } from '../../../lib/guest-review/first-visit'
import { installGuestFetch } from '../../../lib/guest-review/guest-routes'
import { guestInbox, quietRoomTransport } from '../../../lib/guest-review/quiet-stand-ins'
import { GuestAccessProvider } from './guest-access'

export function GuestReview({ session }: { session: GuestSessionView }): JSX.Element {
  return (
    <GuestAccessProvider session={session}>
      <GuestFetch documentId={session.document.id}>
        <SharedReview session={session} />
      </GuestFetch>
    </GuestAccessProvider>
  )
}

function GuestFetch({ documentId, children }: { documentId: string; children: ReactNode }): JSX.Element | null {
  const [installed, setInstalled] = useState(false)
  useLayoutEffect(() => {
    const restore = installGuestFetch(documentId)
    setInstalled(true)
    return () => {
      setInstalled(false)
      restore()
    }
  }, [documentId])
  return installed ? <>{children}</> : null
}

/** The review is all a guest's page holds, so closing it leaves them where they are. */
const STAYS_OPEN = (): void => {}

function SharedReview({ session }: { session: GuestSessionView }): JSX.Element {
  const transport = useMemo(quietRoomTransport, [])
  const review = useDocumentReview(session.document.id, {
    enabled: true,
    transport,
    inbox: guestInbox,
    viewerUserId: session.guest.id,
    revision: null,
  })
  const focusRequest = useFirstVisitFocus(review)
  useReadOnReturn(true, review.room.status, review.round.reload)

  return (
    <DocumentReviewMode
      open
      onOpenChange={STAYS_OPEN}
      review={review}
      documentName={session.document.name}
      picture={session.document.picture}
      canPickAssignee={false}
      focusRequest={focusRequest}
      popoutHref={null}
      protocolFiling={null}
      projectId={null}
    />
  )
}

/** The first time a guest comes in, the item waiting on them opens by itself (v10); the key opens once on its own. */
function useFirstVisitFocus(review: ReturnType<typeof useDocumentReview>): { annotationId: string; key: number } | null {
  const [request, setRequest] = useState<{ annotationId: string; key: number } | null>(null)
  const reviewId = review.round.review?.id ?? null
  const waiting = firstWaitingOn(review.annotations, review.me)
  useEffect(() => {
    if (!reviewId || !waiting || request || firstItemOpened(reviewId)) return
    rememberFirstItemOpened(reviewId)
    setRequest({ annotationId: waiting.id, key: Date.now() })
  }, [reviewId, waiting, request])
  return request
}
