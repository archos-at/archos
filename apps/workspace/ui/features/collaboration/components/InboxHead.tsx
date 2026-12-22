'use client'

import type { JSX, ReactNode } from 'react'
import { AlarmClock, ArrowLeft, Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { cn } from '@/lib/utils'
import type { InboxShelf } from '../lib/inbox-tabs'

export interface InboxHeadProps {
  shelf: InboxShelf | null
  onShelf: (shelf: InboxShelf | null) => void
  title?: string
  back?: ReactNode
  rules?: ReactNode
  /** Null until it is known, so the page never claims an empty desk it has not read. */
  standing: { needs: number; late: number; waitingOn: number; projects: number } | null
  later: number
}

const SHELF_TITLE = { later: 'inbox.shelf.later', done: 'inbox.shelf.done' } as const

/** The page answers its own question first: what needs the reader, in one sentence. */
export function InboxHead({ shelf, onShelf, title, back, rules, standing, later }: InboxHeadProps): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const more = standing ? [standing.waitingOn > 0 && t('inbox.head.waitingOn', { count: standing.waitingOn }), standing.projects > 0 && t('inbox.head.changed', { count: standing.projects })].filter(Boolean).join(' ') : ''
  return (
    <header className="flex flex-col gap-4 pb-8" data-testid="inbox-head">
      <div className="flex min-h-8 flex-wrap items-center gap-x-1 gap-y-2 max-md:-ml-2.5">
        <div className={cn('me-auto min-w-0', !shelf && 'max-md:hidden')}>
          {shelf ? (
            <Button variant="ghost" size="sm" className="text-muted-foreground -ml-2.5" onClick={() => onShelf(null)} data-testid="inbox-shelf-back" data-attr="inbox-shelf-back">
              <ArrowLeft aria-hidden />
              {t('inbox.title')}
            </Button>
          ) : (
            back
          )}
        </div>
        <Button variant="ghost" size="sm" className="text-muted-foreground" aria-current={shelf === 'later' ? 'page' : undefined} onClick={() => onShelf('later')} data-testid="inbox-shelf-later" data-attr="inbox-shelf-later">
          <AlarmClock aria-hidden />
          {t('inbox.shelf.later')}
          {later > 0 && <span className="tabular-nums">{later}</span>}
        </Button>
        <Button variant="ghost" size="sm" className="text-muted-foreground" aria-current={shelf === 'done' ? 'page' : undefined} onClick={() => onShelf('done')} data-testid="inbox-shelf-done" data-attr="inbox-shelf-done">
          <Check aria-hidden />
          {t('inbox.shelf.done')}
        </Button>
        {rules}
      </div>
      {shelf ? (
        <h1 className="text-2xl font-medium tracking-tight text-balance">{t(SHELF_TITLE[shelf])}</h1>
      ) : (
        <div className="flex flex-col gap-1.5">
          {title && <p className="text-muted-foreground text-sm max-md:sr-only">{title}</p>}
          <h1 className="text-2xl font-medium tracking-tight min-h-9 text-balance" data-testid="inbox-standing">
            {standing && (standing.needs === 0 ? t('inbox.head.nothing') : t(standing.late > 0 ? 'inbox.head.needsLate' : 'inbox.head.needs', { count: standing.needs, late: standing.late }))}
          </h1>
          <p className="text-muted-foreground min-h-6 text-pretty">{more}</p>
        </div>
      )}
    </header>
  )
}
