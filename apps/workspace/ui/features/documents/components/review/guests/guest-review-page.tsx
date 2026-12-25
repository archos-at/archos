'use client'

import { useEffect, useLayoutEffect, useMemo, useState, type JSX, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { PAGE_TITLE_CLASS } from '@/components/ui/page-header'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { filesCopy } from '@/i18n/namespaces/files'
import { readGuestSession } from '@/lib/guest-review/client'
import type { GuestSessionView } from '@/lib/guest-review/wire'
import { DocumentReviewMode } from '../document-review'
import { useDocumentReview } from '../../../hooks/use-document-review'
import { useReadOnReturn } from '../../../hooks/use-read-on-return'
import { firstItemOpened, firstWaitingOn, rememberFirstItemOpened } from '../../../lib/guest-review/first-visit'
import { installGuestFetch } from '../../../lib/guest-review/guest-routes'
import { guestInbox, quietRoomTransport } from '../../../lib/guest-review/quiet-stand-ins'
import { GuestAccessProvider } from './guest-access'

type PageState = { kind: 'opening' } | { kind: 'closed' } | { kind: 'unread' } | { kind: 'open'; session: GuestSessionView }

export function GuestReviewPage({ refused }: { refused: boolean }): JSX.Element {
  const t = useTranslations(filesCopy)
  const tc = useTranslations(commonCopy)
  const [state, setState] = useState<PageState>(refused ? { kind: 'closed' } : { kind: 'opening' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (refused) return
    let live = true
    readGuestSession()
      .then((session) => live && setState(session ? { kind: 'open', session } : { kind: 'closed' }))
      .catch(() => live && setState({ kind: 'unread' }))
    return () => {
      live = false
    }
  }, [refused, attempt])

  if (state.kind === 'open') {
    return (
      <GuestAccessProvider session={state.session}>
        <GuestFetch documentId={state.session.document.id}>
          <GuestReview session={state.session} />
        </GuestFetch>
      </GuestAccessProvider>
    )
  }
  return (
    <main id="main-content" className="flex min-h-dvh items-center justify-center px-4" data-testid="guest-review-page">
      {state.kind === 'opening' ? (
        <p className="text-muted-foreground text-sm">{t('review.guest.opening')}</p>
      ) : state.kind === 'unread' ? (
        <div className="max-w-sm text-center" data-testid="guest-review-unread">
          <h1 className={PAGE_TITLE_CLASS}>{t('review.guest.unreadTitle')}</h1>
          <Button
            type="button"
            variant="secondary"
            className="mt-4"
            onClick={() => {
              setState({ kind: 'opening' })
              setAttempt((count) => count + 1)
            }}
            data-attr="guest-review-retry"
          >
            {tc('actions.retry')}
          </Button>
        </div>
      ) : (
        <div className="max-w-sm text-center" data-testid="guest-link-closed">
          <h1 className={PAGE_TITLE_CLASS}>{t('review.guest.closedTitle')}</h1>
          <p className="text-muted-foreground mt-2 text-sm">{t('review.guest.closedBody')}</p>
        </div>
      )}
    </main>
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

function GuestReview({ session }: { session: GuestSessionView }): JSX.Element {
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
