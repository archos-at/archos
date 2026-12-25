'use client'

import { useId, useRef, useState, type FC } from 'react'
import { ChevronRight } from 'lucide-react'
import { useHeightGlide } from '@/components/motion/height-glide'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { SectionLabel } from '@/components/ui/section-label'
import { useSeenOnce } from '@/hooks/use-seen-once'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import { useLivePage } from '../hooks/use-live-page'
import { CARD_SHELL } from './card-chrome'
import { OpenPageLink, PageSign, PageWay, pageName, type SaidPage } from './page-card-parts'

const ALL_SHOWN_UP_TO = 6
const FIRST_SHOWN = 5

const PageRow: FC<{ said: SaidPage }> = ({ said }) => {
  const t = useTranslations(chatCopy)
  const [ref, seen] = useSeenOnce<HTMLLIElement>()
  const { page, retry } = useLivePage(said.document_id, seen)
  const { title, icon } = pageName(said, page)
  const titleId = useId()
  const isHere = page.state === 'here'
  return (
    <li
      ref={ref}
      data-testid="page-card-row"
      data-state={page.state}
      className={cn(
        'rounded-control relative -mx-2 flex min-h-12 items-center gap-3 px-2 py-1.5',
        isHere && 'duration-quick pointer-fine:hover:bg-hover transition-colors ease-out motion-reduce:transition-none'
      )}
    >
      <PageSign icon={page.state === 'gone' ? null : icon} className="w-5 text-center text-lg" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span id={titleId} className={cn('truncate text-sm font-medium', page.state === 'gone' ? 'text-muted-foreground' : 'text-foreground')}>
          {title ?? t('cards.page.untitled')}
        </span>
        <span className="card-caption text-muted-foreground flex min-h-[1lh] min-w-0 items-center gap-1.5">
          {page.state === 'gone' && t('cards.page.gone')}
          {page.state === 'unread' && t('cards.page.unread')}
          {isHere && (
            <>
              <span className="shrink-0">{t(`cards.page.eyebrow.${said.change}`)}</span>
              <span aria-hidden>·</span>
              <PageWay page={page} />
            </>
          )}
        </span>
      </span>
      {isHere && (
        <>
          <ChevronRight aria-hidden className="text-muted-foreground size-4 shrink-0" />
          <OpenPageLink href={page.href} labelledBy={titleId} attr="answer-page-card-list-open" className="rounded-control" />
        </>
      )}
      {page.state === 'unread' && (
        <Button type="button" variant="ghost" size="sm" data-attr="answer-page-card-retry" onClick={retry}>
          {t('cards.page.retry')}
        </Button>
      )}
    </li>
  )
}

export const PageCardList: FC<{ pages: readonly SaidPage[] }> = ({ pages }) => {
  const t = useTranslations(chatCopy)
  const [isOpen, setOpen] = useState(false)
  const rowsRef = useRef<HTMLUListElement>(null)
  useHeightGlide(rowsRef, isOpen)
  const folds = pages.length > ALL_SHOWN_UP_TO
  const shown = folds && !isOpen ? pages.slice(0, FIRST_SHOWN) : pages
  const heading = t('cards.page.several', { count: pages.length })
  return (
    <Card role="group" aria-label={heading} data-testid="page-card-list" className={cn(CARD_SHELL, 'gap-1 p-4 sm:p-5')}>
      <SectionLabel>{heading}</SectionLabel>
      <ul ref={rowsRef} className="flex flex-col">
        {shown.map((said) => (
          <PageRow key={said.document_id} said={said} />
        ))}
      </ul>
      {folds && (
        <Button type="button" variant="ghost" size="sm" aria-expanded={isOpen} data-attr="answer-page-card-all" className="-ml-3.5 self-start" onClick={() => setOpen(!isOpen)}>
          {isOpen ? t('cards.page.showFewer') : t('cards.page.showAll', { count: pages.length })}
        </Button>
      )}
    </Card>
  )
}
