'use client'

import { useState, type JSX } from 'react'
import { PersonAvatar } from '@/components/ui/avatar-stack'
import { Button } from '@/components/ui/button'
import { CommentPin } from '@/components/ui/comment-pin'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { formatShortDay, localCalendarDay } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { AnnotationView } from '@/lib/annotations/types'
import type { RevisionItem, SheetRevisionView } from '@/lib/documents/sheet-revisions-wire'
import type { ReviewPersonView } from '@/lib/drawing-reviews/wire'
import { titleOf } from '../../lib/item-title'
import { closedInLine } from '../../lib/sheet-revisions'
import { ballRowClassName } from '../review/ball-row'
import { markInk } from '../review/review-page-layer'

const SHOWN = 3

export function OlderRevisionPanel({
  view,
  items,
  selectedId = null,
  onOpen,
  minutes = null,
  presentation = 'rail',
}: {
  view: SheetRevisionView
  /** The sheet's annotations as they stood (`asTheyStood`), in the order of `view.items`. */
  items: readonly AnnotationView[]
  selectedId?: string | null
  onOpen: (annotation: AnnotationView) => void
  minutes?: { day: string; open: () => void } | null
  presentation?: 'rail' | 'sheet'
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const today = localCalendarDay()
  const day = (value: string) => formatShortDay(value, locale, today)
  const review = view.review
  const facts = new Map(view.items.map((item) => [item.annotationId, item]))
  const open = items.filter((annotation) => facts.get(annotation.id)?.state === 'open')
  const closed = items.filter((annotation) => facts.get(annotation.id)?.state === 'closed')
  const number = view.revision.number
  return (
    <aside
      data-testid="review-older-panel"
      aria-label={t('review.head.title', { number })}
      className={cn('bg-background flex flex-col', presentation === 'rail' ? 'h-full w-[22rem] shrink-0 border-l max-lg:hidden' : 'min-h-0 flex-1')}
    >
      <div className="flex h-10 shrink-0 items-center justify-between gap-3 px-4 pt-3.5">
        <span className="text-muted-foreground truncate text-xs font-medium">
          {review ? t('review.head.title', { number }) : t('review.revisions.older.noReview', { number })}
        </span>
        {review && (review.closedAt || review.dueOn) && (
          <span className="text-muted-foreground shrink-0 text-xs">
            {review.closedAt ? t('review.head.closedOn', { day: day(localCalendarDay(new Date(review.closedAt))) }) : t('review.head.until', { day: day(review.dueOn as string) })}
          </span>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {open.length > 0 && (
          <Group title={t('review.revisions.older.openGroup', { count: open.length })} marks={open} facts={facts} selectedId={selectedId} onOpen={onOpen} />
        )}
        {closed.length > 0 && (
          <Group title={t('review.balls.closed', { count: closed.length })} marks={closed} facts={facts} selectedId={selectedId} onOpen={onOpen} />
        )}
        {review && review.people.length > 0 && <People people={review.people} />}
      </div>
      {minutes && (
        <div className="flex shrink-0 gap-2 px-4 pt-3 pb-4">
          <Button type="button" variant="secondary" size="sm" onClick={minutes.open} data-attr="review-open-minutes">
            {t('review.foot.openMinutes', { day: day(minutes.day) })}
          </Button>
        </div>
      )}
    </aside>
  )
}

function Group({
  title,
  marks,
  facts,
  selectedId,
  onOpen,
}: {
  title: string
  marks: readonly AnnotationView[]
  facts: ReadonlyMap<string, RevisionItem>
  selectedId: string | null
  onOpen: (annotation: AnnotationView) => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const [all, setAll] = useState(false)
  const shown = all ? marks : marks.slice(0, SHOWN)
  return (
    <section aria-label={title} data-testid="review-older-group" className="pt-4 pb-2">
      <h3 className="text-muted-foreground text-xs font-medium">{title}</h3>
      <div className="bg-card mt-2 overflow-hidden rounded-surface border">
        <ul>
          {shown.map((annotation) => (
            <li key={annotation.id} className="after:bg-border relative after:absolute after:right-3 after:bottom-0 after:left-[50px] after:h-px last:after:hidden">
              <OlderRow annotation={annotation} item={facts.get(annotation.id)} selected={annotation.id === selectedId} onOpen={onOpen} />
            </li>
          ))}
        </ul>
        {shown.length < marks.length && (
          <button
            type="button"
            data-attr="review-older-more"
            data-testid="review-older-more"
            onClick={() => setAll(true)}
            className="text-muted-foreground hover:text-foreground hover:bg-hover flex h-12 w-full items-center pl-[50px] text-left text-[13px] shadow-[inset_0_1px_0_var(--border)] transition-colors duration-quick ease-out"
          >
            {t('review.balls.more', { count: marks.length - shown.length })}
          </button>
        )}
      </div>
    </section>
  )
}

function OlderRow({
  annotation,
  item,
  selected,
  onOpen,
}: {
  annotation: AnnotationView
  item: RevisionItem | undefined
  selected: boolean
  onOpen: (annotation: AnnotationView) => void
}): JSX.Element {
  const older = useTranslations(filesCopy, 'review.revisions.older')
  const ended = item ? closedInLine(item) : null
  const closed = item?.state === 'closed'
  const facts = { number: annotation.number, revision: ended?.revision ?? 0 }
  const meta = !ended ? older('openRow', facts) : ended.how === 'dismissed' ? older('dismissedIn', facts) : older('closedIn', facts)
  return (
    <button
      type="button"
      className={ballRowClassName(selected)}
      onClick={() => onOpen(annotation)}
      data-attr="review-older-row"
      data-testid="review-older-row"
      data-state={item?.state}
    >
      <CommentPin as="span" number={annotation.number} color={markInk(annotation)} proposed={annotation.status === 'proposed'} done={closed} />
      <span className="min-w-0 flex-1">
        <span className="text-foreground block truncate text-[13px] leading-5 font-medium">{titleOf(annotation)}</span>
        <span className="text-muted-foreground block truncate text-xs leading-4">{meta}</span>
      </span>
    </button>
  )
}

function People({ people }: { people: readonly ReviewPersonView[] }): JSX.Element {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const today = localCalendarDay()
  const said = (person: ReviewPersonView): string => {
    if (person.response && person.respondedAt) {
      return t('review.revisions.older.response', {
        response: t(`review.response.words.${person.response}`),
        day: formatShortDay(localCalendarDay(new Date(person.respondedAt)), locale, today),
      })
    }
    if (person.role === 'drafts') return t('review.balls.does.drafts')
    if (person.role === 'follows') return t('review.revisions.older.followed')
    if (person.role === 'responds') return t('review.revisions.older.noResponse')
    return t('review.revisions.older.reviewed')
  }
  return (
    <section data-testid="review-older-people" className="pt-4 pb-2">
      <h3 className="text-muted-foreground text-xs font-medium">{t('review.revisions.older.alsoInReview')}</h3>
      <ul className="mt-2 flex flex-col gap-2">
        {people.map((person) => (
          <li key={person.personId} className="flex min-h-8 items-center gap-2.5 text-[13px]" data-testid="review-older-person">
            <PersonAvatar person={{ userId: person.personId, name: person.name }} size="xs" />
            <span className="text-foreground min-w-0 truncate font-medium">{person.name}</span>
            <span className="text-muted-foreground min-w-0 truncate text-xs">{[person.label, said(person)].filter(Boolean).join(' · ')}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
