'use client'

import { memo, useState, type JSX } from 'react'
import { useMediaQuery } from '@/hooks/use-media-query'
import { CheckCheck, ChevronDown, MousePointerClick, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import {
  isForReader,
  isLive,
  isMeasurement,
  isOpenItem,
  isProposedItem,
  type AnnotationView,
} from '@/lib/annotations/types'
import { cn } from '@/lib/utils'
import type { DocumentReview, ReviewFilter } from '../../hooks/use-document-review'
import { MarkRowContent, markRowClassName } from './mark-row'
import { keptMeasurements, MeasurementsGroup } from './measurements-group'
import { measurementTotals } from './measurement-total'
import { FindingFilterBar, NoSuchFindings } from './finding-filter-bar'
import { CarriedFrom, EarlierBar, type CheckFixed } from './review-carry-groups'
import { SitePhotoProposals } from './site-photo-proposals'

export type OpenMark = (annotation: AnnotationView, byKeyboard?: boolean) => void

const Row = memo(function Row({
  annotation,
  viewerId,
  selected,
  unread,
  onHover,
  onOpen,
}: {
  annotation: AnnotationView
  viewerId: string | null
  selected: boolean
  unread: boolean
  onHover: (annotationId: string | null) => void
  onOpen: OpenMark
}): JSX.Element {
  return (
    <li>
      <button data-attr="review-row"
        type="button"
        data-testid="review-row"
        aria-current={selected || undefined}
        onClick={(event) => onOpen(annotation, event.detail === 0)}
        onPointerEnter={() => onHover(annotation.id)}
        onPointerLeave={() => onHover(null)}
        className={markRowClassName(selected)}
      >
        <MarkRowContent annotation={annotation} viewerId={viewerId} unread={unread} />
      </button>
    </li>
  )
})

function Pages({
  marks,
  review,
  onOpen,
}: {
  marks: readonly AnnotationView[]
  review: DocumentReview
  onOpen: OpenMark
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const pages = [...new Set(marks.map((annotation) => annotation.page))]
  const headed = new Set(review.annotations.map((annotation) => annotation.page)).size > 1
  return (
    <>
      {pages.map((page) => (
        <section key={page} aria-label={t('review.page', { page })}>
          {headed && (
            <h3 className="text-muted-foreground px-2.5 pt-3 pb-1 text-[11px] font-medium">
              {t('review.page', { page })}
            </h3>
          )}
          <ul className="space-y-0.5">
            {marks
              .filter((annotation) => annotation.page === page)
              .map((annotation) => (
                <Row
                  key={annotation.id}
                  annotation={annotation}
                  viewerId={review.me}
                  selected={annotation.id === review.selectedId}
                  unread={review.unread.has(annotation.id) && annotation.id !== review.selectedId}
                  onHover={review.hover}
                  onOpen={onOpen}
                />
              ))}
          </ul>
        </section>
      ))}
    </>
  )
}

const FILTERS: ReviewFilter[] = ['open', 'closed']

export function tabCounts(
  annotations: readonly Pick<AnnotationView, 'status' | 'assigneeUserId' | 'shape'>[],
  mine: { on: boolean; me: string | null }
): Record<ReviewFilter | 'proposed', number> {
  const shown = mine.on ? annotations.filter((annotation) => isForReader(annotation, mine.me)) : annotations
  return {
    open: shown.filter(isOpenItem).length,
    proposed: shown.filter(isProposedItem).length,
    closed: shown.filter((annotation) => !isLive(annotation) && !isMeasurement(annotation)).length,
  }
}

export function ReviewPanel({
  review,
  onOpen,
  onWalkProposals,
  onCheckFixed,
  presentation = 'rail',
}: {
  review: DocumentReview
  onOpen: OpenMark
  onWalkProposals?: () => void
  onCheckFixed?: CheckFixed
  presentation?: 'rail' | 'sheet'
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const { listed, filter, setFilter, load, mine, setMine } = review
  const counts = tabCounts(review.annotations, { on: mine, me: review.me })
  const [proposalsOpen, setProposalsOpen] = useState(true)
  const proposals = filter === 'open' ? listed.filter((annotation) => annotation.status === 'proposed') : []
  const rest = listed.filter((annotation) => !proposals.includes(annotation))
  const measurements = filter === 'open' && !mine ? keptMeasurements(review.annotations) : []

  return (
    <aside
      data-testid="review-panel"
      aria-label={t('annotations.section')}
      className={cn(
        'bg-background flex flex-col',
        presentation === 'rail' ? 'h-full w-[22rem] shrink-0 border-l max-lg:hidden' : 'min-h-0 flex-1',
      )}
    >
      <div className="flex items-center gap-2 px-4 pt-4 pb-3">
        {/* Two buttons that say which is on, not a tab list: there is no tab panel, and Tab reaches each. */}
        <div role="group" aria-label={t('review.filter')} className="bg-muted inline-flex rounded-control p-0.5">
          {FILTERS.map((option) => {
            const count = counts[option]
            return (
              <button data-attr="files-filter"
                key={option}
                type="button"
                aria-pressed={filter === option}
                data-testid={`review-filter-${option}`}
                onClick={() => setFilter(option)}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors duration-quick ease-out pointer-coarse:h-11',
                  filter === option ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {t(`review.filters.${option}`)}
                {count > 0 && <span className="text-muted-foreground tabular-nums">{count}</span>}
                {option === 'open' && counts.proposed > 0 && (
                  <span className="text-muted-foreground" data-testid="review-filter-open-proposed">
                    · {t('annotations.listedProposedShort', { count: counts.proposed })}
                  </span>
                )}
              </button>
            )
          })}
        </div>
        <button data-attr="review-filter-mine"
          type="button"
          aria-pressed={mine}
          data-testid="review-filter-mine"
          onClick={() => setMine(!mine)}
          className={cn(
            'ml-auto inline-flex h-7 items-center rounded-full border px-2.5 text-xs font-medium transition-colors duration-quick ease-out pointer-coarse:h-11 pointer-coarse:px-3.5',
            mine ? 'bg-foreground text-background border-transparent' : 'text-muted-foreground hover:text-foreground'
          )}
        >
          {t('review.mine')}
        </button>
      </div>

      <FindingFilterBar review={review} />

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {load === 'loading' ? (
          <div className="flex justify-center py-10">
            <Spinner size="sm" />
          </div>
        ) : load === 'error' ? (
          <div className="space-y-2 px-2 py-6 text-center">
            <p className="text-muted-foreground text-sm">{t('annotations.loadError')}</p>
            <Button type="button" variant="secondary" size="sm" onClick={review.retry}>
              {t('annotations.retry')}
            </Button>
          </div>
        ) : (
          <>
            {filter === 'open' && <SitePhotoProposals review={review} onOpen={onOpen} />}
            {filter === 'open' &&
              review.carried.map((group) => (
                <CarriedFrom key={group.from.id} review={review} agent={review.piloti} group={group} onCheckFixed={onCheckFixed} />
              ))}
            {filter === 'open' && <EarlierBar review={review} agent={review.piloti} onCheckFixed={onCheckFixed} />}
            {listed.length === 0 ? (
              review.findingFilter === 'all' ? <EmptyList review={review} /> : <NoSuchFindings />
            ) : (
              <ListedMarks
                review={review}
                proposals={proposals}
                rest={rest}
                proposalsOpen={proposalsOpen}
                setProposalsOpen={setProposalsOpen}
                onOpen={onOpen}
                onWalkProposals={onWalkProposals}
              />
            )}
            {measurements.length > 0 && (
              <MeasurementsGroup count={measurements.length} totals={measurementTotals(measurements)}>
                {measurements.map((annotation) => (
                  <Row
                    key={annotation.id}
                    annotation={annotation}
                    viewerId={review.me}
                    selected={annotation.id === review.selectedId}
                    unread={review.unread.has(annotation.id) && annotation.id !== review.selectedId}
                    onHover={review.hover}
                    onOpen={onOpen}
                  />
                ))}
              </MeasurementsGroup>
            )}
          </>
        )}
      </div>
    </aside>
  )
}

function ListedMarks({
  review,
  proposals,
  rest,
  proposalsOpen,
  setProposalsOpen,
  onOpen,
  onWalkProposals,
}: {
  review: DocumentReview
  proposals: readonly AnnotationView[]
  rest: readonly AnnotationView[]
  proposalsOpen: boolean
  setProposalsOpen: (update: (open: boolean) => boolean) => void
  onOpen: OpenMark
  onWalkProposals?: () => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  return (
    <>
      {proposals.length > 0 && (
        <section
          data-testid="review-proposals"
          className="border-foreground/25 mx-0.5 mb-2 rounded-surface border border-dashed"
        >
          <div className="flex items-center gap-2 px-2.5 py-2">
            <button data-attr="files-proposals-open"
              type="button"
              aria-expanded={proposalsOpen}
              onClick={() => setProposalsOpen((open) => !open)}
              className="text-foreground flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs font-medium"
            >
              <Sparkles className="size-3.5" aria-hidden />
              {t('review.proposalsGroup', { count: proposals.length })}
              <ChevronDown
                className={cn('text-muted-foreground size-3.5 transition-transform duration-quick', !proposalsOpen && '-rotate-90')}
                aria-hidden
              />
            </button>
            {onWalkProposals && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-xs"
                data-testid="review-walk-proposals"
                onClick={onWalkProposals}
              >
                {t('review.walkProposals')}
              </Button>
            )}
          </div>
          {proposalsOpen && (
            <div className="px-0.5 pb-1">
              <Pages marks={proposals} review={review} onOpen={onOpen} />
              <p className="text-muted-foreground px-2.5 pt-1 pb-1.5 text-[11px] leading-4" data-testid="review-proposals-legend">
                {t('review.proposalsLegend')}
              </p>
            </div>
          )}
        </section>
      )}
      <Pages marks={rest} review={review} onOpen={onOpen} />
    </>
  )
}

function EmptyList({ review }: { review: DocumentReview }): JSX.Element {
  const t = useTranslations(filesCopy)
  const { counts, filter, mine } = review
  const annotations = review.annotations.filter((annotation) => !isMeasurement(annotation))
  const touch = useMediaQuery('(pointer: coarse)')
  const allDone = filter === 'open' && !mine && annotations.length > 0 && counts.open + counts.proposed === 0
  const Icon = allDone ? CheckCheck : MousePointerClick
  const key = mine
    ? 'mine'
    : allDone
      ? 'done'
      : annotations.length === 0
        ? review.canAnnotate
          ? 'none'
          : 'readOnly'
        : filter
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center" data-testid="review-empty">
      <span className="bg-muted text-muted-foreground flex size-10 items-center justify-center rounded-full">
        <Icon className="size-5" aria-hidden />
      </span>
      <p className="text-foreground mt-3 text-sm font-medium">{t(`review.empty.${key}Title`)}</p>
      <p className="text-muted-foreground mt-1 text-xs leading-5">
        {key === 'none' && touch ? t('review.empty.noneBodyTouch') : t(`review.empty.${key}Body`)}
      </p>
    </div>
  )
}
