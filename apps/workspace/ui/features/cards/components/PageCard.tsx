'use client'

import { useId, type FC } from 'react'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { FittedName } from '@/components/ui/fitted-name'
import { SectionLabel } from '@/components/ui/section-label'
import { Skeleton } from '@/components/ui/skeleton'
import { PageThumbnail } from '@/features/documents/chat-card-parts'
import { useSeenOnce } from '@/hooks/use-seen-once'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import { useLivePage, type LivePage } from '../hooks/use-live-page'
import { CARD_SHELL, DECISION_BUTTON, DECISION_ROW } from './card-chrome'
import { OpenPageLink, PageSign, PageWay, pageName, type SaidPage } from './page-card-parts'

const PageSheet: FC<{ page: LivePage; seen: boolean }> = ({ page, seen }) => (
  <div
    aria-hidden
    className="rounded-surface bg-sheet duration-quick phone:h-[72px] phone:w-14 group-hover/tile:shadow-sheet-pointer relative h-[124px] w-24 shrink-0 overflow-hidden shadow-sm transition-shadow ease-out motion-reduce:transition-none"
  >
    <div className="absolute top-0 left-0 h-[200%] w-[200%] origin-top-left scale-50">
      {page.state === 'here' ? <PageThumbnail file={page.file} visible={seen} footed={false} /> : <Skeleton className="size-full rounded-none" />}
    </div>
  </div>
)

export const PageCard: FC<{ said: SaidPage }> = ({ said }) => {
  const t = useTranslations(chatCopy)
  const [ref, seen] = useSeenOnce<HTMLDivElement>()
  const { page, retry } = useLivePage(said.document_id, seen)
  const { title, icon } = pageName(said, page)
  const name = title ?? t('cards.page.untitled')
  const eyebrow = t(`cards.page.eyebrow.${said.change}`)
  const titleId = useId()
  const openId = useId()
  const isLost = page.state === 'gone' || page.state === 'unread'

  return (
    <Card
      ref={ref}
      role="group"
      aria-label={`${eyebrow}: ${name}`}
      aria-busy={page.state === 'reading' || undefined}
      data-testid="page-card"
      data-state={page.state}
      className={cn(CARD_SHELL, 'group/tile relative gap-3 p-4 sm:p-5')}
    >
      <div className="phone:gap-3 flex min-w-0 gap-4">
        {!isLost && <PageSheet page={page} seen={seen} />}
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <SectionLabel>{eyebrow}</SectionLabel>
          <div id={titleId} className={cn('card-title flex min-w-0 items-start gap-2', page.state === 'gone' ? 'text-muted-foreground' : 'text-foreground')}>
            {page.state !== 'gone' && <PageSign icon={icon} className="mt-[0.15em]" />}
            <FittedName text={name} lines={2} className="min-w-0 flex-1" />
          </div>
          <div className="card-caption text-muted-foreground min-h-[1lh]">
            {page.state === 'here' && <PageWay page={page} />}
            {page.state === 'gone' && t('cards.page.gone')}
            {page.state === 'unread' && <span role="status">{t('cards.page.unread')}</span>}
          </div>
        </div>
      </div>
      {page.state === 'here' && (
        <>
          <div aria-hidden className={DECISION_ROW}>
            <span id={openId} className={cn(buttonVariants({ variant: 'secondary', size: 'sm' }), 'group-hover/tile:bg-sheet-hover dark:group-hover/tile:bg-hover', DECISION_BUTTON)}>
              {t('cards.page.open')}
            </span>
          </div>
          <OpenPageLink href={page.href} labelledBy={`${openId} ${titleId}`} attr="answer-page-card-open" className="rounded-[inherit]" />
        </>
      )}
      {page.state === 'unread' && (
        <div className={DECISION_ROW}>
          <Button type="button" variant="secondary" size="sm" data-attr="answer-page-card-retry" className={DECISION_BUTTON} onClick={retry}>
            {t('cards.page.retry')}
          </Button>
        </div>
      )}
    </Card>
  )
}
