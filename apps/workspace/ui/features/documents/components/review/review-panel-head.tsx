'use client'

import type { JSX } from 'react'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { formatShortDay, localCalendarDay } from '@/lib/format'
import type { DocumentReview } from '../../hooks/use-document-review'
import { ballCount } from '../../lib/review-balls'
import { sinceLastVisit, visitDay } from '../../lib/review-since'

/** "Review · Revision 3" and "until 11 Dec"; while one person's group is open, how much is open in all (v8). */
export function ReviewPanelHead({ review }: { review: DocumentReview }): JSX.Element {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const today = localCalendarDay()
  const { round, balls, focus } = review
  const current = round.review
  if (!current) {
    return (
      <div className="flex h-10 shrink-0 items-center justify-between px-4 pt-3.5" data-testid="review-panel-head">
        <span className="text-muted-foreground text-xs font-medium">{round.loaded ? t('review.head.none') : t('review.head.titlePlain')}</span>
      </div>
    )
  }
  const title = current.revisionNumber ? t('review.head.title', { number: current.revisionNumber }) : t('review.head.titlePlain')
  const open = balls.groups.filter((group) => group.key !== 'note').reduce((sum, group) => sum + ballCount(group), 0)
  const day = (value: string) => formatShortDay(value, locale, today)
  const right = current.closedAt
    ? t('review.head.closedOn', { day: day(localCalendarDay(new Date(current.closedAt))) })
    : focus?.startsWith('person:')
      ? current.dueOn
        ? t('review.head.openUntil', { count: open, day: day(current.dueOn) })
        : t('review.head.open', { count: open })
      : current.dueOn
        ? t('review.head.until', { day: day(current.dueOn) })
        : ''
  return (
    <div className="flex h-10 shrink-0 items-center justify-between gap-3 px-4 pt-3.5" data-testid="review-panel-head">
      <span className="text-muted-foreground truncate text-xs font-medium">
        <span className="inline-block max-w-full truncate align-bottom">{title}</span>
      </span>
      {right && (
        <span className="text-muted-foreground shrink-0 text-xs" data-testid="review-panel-head-right">
          {right}
        </span>
      )}
    </div>
  )
}

/** "Since Tue: 3 replies, 1 response, 3 suggestions": what others did since the reader was here before. */
export function SinceLastVisit({ review }: { review: DocumentReview }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const { round } = review
  const counts = sinceLastVisit(review.annotations, round.review?.people ?? [], round.previousVisitAt, review.me)
  if (!counts || !round.previousVisitAt) return null
  const parts = [
    counts.items > 0 ? t('review.head.items', { count: counts.items }) : null,
    counts.replies > 0 ? t('review.head.replies', { count: counts.replies }) : null,
    counts.responses > 0 ? t('review.head.responses', { count: counts.responses }) : null,
    counts.suggestions > 0 ? t('review.head.suggestions', { count: counts.suggestions }) : null,
  ].filter((part): part is string => part !== null)
  const when = visitDay(round.previousVisitAt, locale)
  const day = 'weekday' in when ? when.weekday : formatShortDay(when.day, locale)
  return (
    <p className="text-muted-foreground pt-2 text-xs" data-testid="review-since">
      {t('review.head.since', { day, parts: parts.join(', ') })}
    </p>
  )
}
