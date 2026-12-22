'use client'

import type { JSX, ReactNode } from 'react'
import { Clock, TriangleAlert } from 'lucide-react'
import { PersonAvatar } from '@/components/ui/avatar-stack'
import { CommentPin } from '@/components/ui/comment-pin'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { reviewMeetingsCopy } from '@/i18n/namespaces/review-meetings'
import { formatCalendarDate, formatShortDay, localCalendarDay } from '@/lib/format'
import { isLive, isMeasurement, isOverdue, type AnnotationView } from '@/lib/annotations/types'
import type { MeetingRecordView } from '@/lib/review-meetings/wire'
import { cn } from '@/lib/utils'
import { formatRounded } from '../../lib/tape-format'
import { foundByAgent, hasNoted, isChange, looksFixedOnPhoto, raisedBy, raiserOf, waitsOn } from '../../lib/review-balls'
import { titleOf } from '../../lib/item-title'
import { markWordKey } from '../../lib/mark-word'
import { MarkBody } from './mark-body'
import { useAgentByline } from './agent-attribution'
import { markInk, pinLabel } from './review-page-layer'
import { FindingGlyph } from './finding-look'
import type { CarriedMeta } from '../../lib/revision-changes'
import { CarriedMetaLine } from './revision-changes/carried-meta'
import { markRef, pinFace } from '../../lib/mark-ref'

/** A row of the one list: the pin, a title on one line, and one line that says where the item stands. */
export const ballRowClassName = (selected = false): string =>
  cn(
    'flex h-14 w-full items-center gap-3.5 pr-3 pl-4 text-left transition-colors duration-quick ease-out outline-none',
    'hover:bg-hover focus-visible:ring-ring/60 focus-visible:ring-2 focus-visible:ring-inset',
    selected && 'bg-selected hover:bg-selected',
  )

const firstLine = (text: string): string => text.split('\n').find((line) => line.trim())?.trim() ?? text

export function BallRowContent({
  annotation,
  viewerId,
  canDecide,
  unread = false,
  action = null,
  decided = null,
  carried = null,
}: {
  annotation: AnnotationView
  viewerId: string | null
  canDecide: boolean
  unread?: boolean
  decided?: MeetingRecordView | null
  carried?: CarriedMeta | null
  /** A hover action, on the meta line's right: it never shortens the title. */
  action?: ReactNode
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const live = isLive(annotation)
  const measured = isMeasurement(annotation)
  const title = titleOf(annotation) || (measured ? t('annotations.measurement') : '')
  return (
    <>
      <span className="sr-only" data-testid="mark-row-label">
        {`${pinLabel(t, annotation, undefined, undefined, { unread })}. `}
      </span>
      <CommentPin
        as="span"
        number={pinFace(annotation)}
        color={markInk(annotation)}
        proposed={annotation.status === 'proposed'}
        found={foundByAgent(annotation)}
        forYou={waitsOn(annotation, { me: viewerId, canDecide })}
        done={!live}
        unread={unread}
      />
      <span className="min-w-0 flex-1">
        <span className={cn('block truncate text-[13px] leading-5 font-medium', live ? 'text-foreground' : 'text-muted-foreground')} data-testid="review-row-title">
          <MarkBody text={title} mentions={annotation.mentions} viewerId={viewerId} oneLine />
        </span>
        <span className="flex h-4 items-center gap-2">
          <span className="text-muted-foreground min-w-0 flex-1 truncate text-xs leading-4" data-testid="review-row-meta">
            <RowMeta annotation={annotation} viewerId={viewerId} decided={decided} carried={carried} />
          </span>
          {action}
        </span>
      </span>
    </>
  )
}

function RowMeta({
  annotation,
  viewerId,
  decided,
  carried,
}: {
  annotation: AnnotationView
  viewerId: string | null
  decided: MeetingRecordView | null
  carried: CarriedMeta | null
}): ReactNode {
  const t = useTranslations(filesCopy)
  const tm = useTranslations(reviewMeetingsCopy)
  const { locale } = useLocale()
  const byline = useAgentByline()
  const today = localCalendarDay()
  const day = (value: string) => formatShortDay(value, locale, today)

  if (isMeasurement(annotation)) {
    return [t('annotations.measurement'), annotation.reading ? formatRounded(annotation.reading, locale) : null, t('review.page', { page: annotation.page })]
      .filter(Boolean)
      .join(' · ')
  }
  if (!isLive(annotation)) {
    const name = annotation.closedByName ?? t('review.someone')
    const ended =
      annotation.status === 'dismissed'
        ? t('review.row.dismissedBy', { name })
        : annotation.kind === 'question'
          ? t('review.row.answeredBy', { name })
          : t('review.row.closedBy', { name })
    return isChange(annotation) ? [markRef(annotation), ended].join(' · ') : t('review.row.closed', { number: annotation.number, ended })
  }
  if (annotation.finding) {
    return (
      <>
        <span className="text-foreground inline-flex items-center gap-1 align-[-2px]" data-testid="mark-row-finding">
          <FindingGlyph finding={annotation.finding} />
          {t(`review.finding.states.${annotation.finding}`)}
        </span>
        {annotation.basis && <span data-testid="mark-row-evidence">{` · ${firstLine(annotation.basis)}`}</span>}
      </>
    )
  }
  if (isChange(annotation)) return <ChangeMeta annotation={annotation} viewerId={viewerId} />
  if (carried) return <CarriedMetaLine meta={carried} />
  const photo = looksFixedOnPhoto(annotation)
  if (photo) return `${t('sitePhoto.proposal.looksFixed', { date: formatCalendarDate(photo.takenAt, locale) })} · ${t('review.ball.ask.confirm')}`
  if (annotation.doneAt) {
    const raiser = raisedBy(annotation)
    const doer = annotation.doneByName ?? t('review.someone')
    if (annotation.sentAt && raiserOf(annotation) === viewerId) {
      return annotation.doneIn ? t('review.row.fixedIn', { where: annotation.doneIn, name: doer }) : t('review.row.fixFrom', { name: doer })
    }
    if (annotation.sentAt) return t('review.row.doneConfirms', { name: raiser?.name ?? t('review.someone') })
    if (annotation.doneHow === 'no_change') {
      return (
        <span className="text-warning inline-flex items-center gap-1" data-testid="review-row-no-change">
          <TriangleAlert className="size-3 shrink-0" aria-hidden />
          {t('review.row.doneNoChange')}
        </span>
      )
    }
    return t('review.row.done')
  }
  if (annotation.status === 'proposed') {
    return annotation.basis
      ? firstLine(annotation.basis)
      : t('review.row.kindFrom', { kind: t('review.row.suggestion'), name: byline(annotation.createdByName) })
  }
  if (decided) {
    const when = day(decided.day)
    if (decided.assigneeId === viewerId) return tm('row.decidedYou', { day: when })
    return decided.assigneeName ? tm('row.decided', { day: when, name: decided.assigneeName }) : tm('row.decidedNobody', { day: when })
  }
  if (isOverdue(annotation, today) && annotation.dueOn) {
    return (
      <span className="text-warning inline-flex items-center gap-1" data-testid="review-row-overdue">
        <Clock className="size-3 shrink-0" aria-hidden />
        {t('review.balls.overdueSince', { day: day(annotation.dueOn) })}
      </span>
    )
  }
  const kind = t(markWordKey(annotation))
  const raiser = raisedBy(annotation)
  const from =
    raiser === null
      ? t('review.row.kindFrom', { kind, name: byline(annotation.createdByName) })
      : raiser.userId === viewerId
        ? kind
        : t('review.row.kindFrom', { kind, name: raiser.name ?? t('review.someone') })
  const parts = [from]
  if (annotation.dueOn) parts.push(t('review.row.due', { day: day(annotation.dueOn) }))
  if (!annotation.onCurrentRevision && annotation.revisionNumber) parts.push(t('review.row.revision', { number: annotation.revisionNumber }))
  return parts.join(' · ')
}

function ChangeMeta({ annotation, viewerId }: { annotation: AnnotationView; viewerId: string | null }): ReactNode {
  const t = useTranslations(filesCopy)
  const guard = annotation.change?.guard ?? null
  const mine = hasNoted(annotation, viewerId)
  const others = (annotation.notedBy ?? []).filter((note) => note.personId !== viewerId)
  if (!mine && others.length > 0) {
    const what = guard ? t('review.row.aGuard', { guard: t(`review.row.guards.${guard}`) }) : t('review.row.noteIt')
    return (
      <span className="inline-flex items-center gap-1" data-testid="review-row-noted-by">
        {t('review.row.changeNotedBy', { what })}
        {others.map((note) => (
          <PersonAvatar key={note.personId} person={{ userId: note.personId, name: note.name ?? note.personId }} size="xs" />
        ))}
      </span>
    )
  }
  if (guard && !mine) return t('review.row.changeGuard', { guard: t(`review.row.guards.${guard}`) })
  const number = annotation.change?.revision ?? annotation.revisionNumber ?? 0
  return mine ? t('review.row.changeNoted', { number }) : t('review.row.change', { number })
}
