'use client'

import { useEffect, useState, type JSX, type ReactNode } from 'react'
import dynamic from 'next/dynamic'
import { Button } from '@/components/ui/button'
import { PAGE_TITLE_CLASS } from '@/components/ui/page-header'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { filesCopy } from '@/i18n/namespaces/files'
import { readGuestSession } from '@/lib/guest-review/client'
import type { GuestSessionView } from '@/lib/guest-review/wire'

const loadReview = () => import('./guest-review').then((module) => module.GuestReview)

const GuestReview = dynamic(loadReview, { ssr: false, loading: () => <Opening /> })

type PageState = { kind: 'opening' } | { kind: 'closed' } | { kind: 'unread' } | { kind: 'open'; session: GuestSessionView }

export function GuestReviewPage({ refused }: { refused: boolean }): JSX.Element {
  const t = useTranslations(filesCopy)
  const tc = useTranslations(commonCopy)
  const [state, setState] = useState<PageState>(refused ? { kind: 'closed' } : { kind: 'opening' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (refused) return
    let live = true
    void loadReview().catch(() => undefined)
    readGuestSession()
      .then((session) => live && setState(session ? { kind: 'open', session } : { kind: 'closed' }))
      .catch(() => live && setState({ kind: 'unread' }))
    return () => {
      live = false
    }
  }, [refused, attempt])

  if (state.kind === 'open') return <GuestReview session={state.session} />
  if (state.kind === 'opening') return <Opening />
  return (
    <GuestPlace>
      {state.kind === 'unread' ? (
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
    </GuestPlace>
  )
}

function GuestPlace({ children }: { children: ReactNode }): JSX.Element {
  return (
    <main id="main-content" className="flex min-h-dvh items-center justify-center px-4" data-testid="guest-review-page">
      {children}
    </main>
  )
}

function Opening(): JSX.Element {
  const t = useTranslations(filesCopy)
  return (
    <GuestPlace>
      <p className="text-muted-foreground text-sm">{t('review.guest.opening')}</p>
    </GuestPlace>
  )
}
