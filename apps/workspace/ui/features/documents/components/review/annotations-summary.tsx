'use client'

import { type JSX, type ReactNode } from 'react'
import { MessageSquareText, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CommentPin } from '@/components/ui/comment-pin'
import { CountPill } from '@/components/ui/count-pill'
import { InspectorGroup, InspectorSection } from '@/components/ui/inspector-group'
import { Skeleton } from '@/components/ui/skeleton'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { isLive, isMeasurement } from '@/lib/annotations/types'
import type { DocumentReview } from '../../hooks/use-document-review'
import { foundByAgent, waitsOn } from '../../lib/review-balls'
import { MarkBody } from './mark-body'
import { markInk } from './review-page-layer'
import { hasLiveMarks, openMarksShortLabel } from '../open-marks-chip'

export function AnnotationsSummary({
  review,
  onShowMark,
  earlier = null,
  protocol = null,
  className,
}: {
  review: DocumentReview
  onShowMark: (annotationId: string) => void
  earlier?: ReactNode
  protocol?: ReactNode
  className?: string
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const live = review.annotations.filter((annotation) => isLive(annotation) && !isMeasurement(annotation))
  const ready = review.load === 'ready'
  return (
    <InspectorSection
      label={t('annotations.section')}
      icon={MessageSquareText}
      action={
        ready && hasLiveMarks(review.counts) ? (
          <CountPill>
            {openMarksShortLabel(t, review.counts)}
          </CountPill>
        ) : undefined
      }
      className={className}
      data-testid="annotations-summary"
    >
      <div>
        <InspectorGroup>
          {review.load === 'loading' && (
            <div role="status" aria-label={t('annotations.loading')} className="flex items-center gap-2.5 px-3 py-2.5" data-testid="annotations-summary-loading">
              <Skeleton className="size-6 shrink-0 rounded-full" />
              <Skeleton className="h-3 flex-1" />
            </div>
          )}
          {review.load === 'error' && (
            <div className="space-y-2 p-3" data-testid="annotations-summary-error">
              <p className="text-muted-foreground text-xs leading-5">{t('annotations.loadError')}</p>
              <Button type="button" variant="secondary" size="sm" className="h-8 gap-1.5" onClick={review.retry}>
                <RotateCcw className="size-3.5" aria-hidden />
                {t('annotations.retry')}
              </Button>
            </div>
          )}
          {ready && (
            live.length === 0 ? (
            <p className="text-muted-foreground px-3 pt-3 text-xs leading-5" data-testid="annotations-summary-empty">
              {t('annotations.empty')}
            </p>
          ) : null
          )}
          {ready && (
            live.map((annotation) => (
            <button data-attr="annotations-summary-row"
              key={annotation.id}
              type="button"
              data-testid="annotations-summary-row"
              onClick={() => onShowMark(annotation.id)}
              onPointerEnter={() => review.hover(annotation.id)}
              onPointerLeave={() => review.hover(null)}
              className="hover:bg-hover border-border/60 flex w-full items-start gap-2.5 border-t px-3 py-2.5 text-left first:border-t-0"
            >
              <CommentPin
                as="span"
                number={annotation.number}
                color={markInk(annotation)}
                proposed={annotation.status === 'proposed'}
                found={foundByAgent(annotation)}
                forYou={waitsOn(annotation, { me: review.me, canDecide: review.canAnnotate })}
              />
              <span className="min-w-0 flex-1">
                <span className="text-foreground line-clamp-2 text-xs leading-5">
                  <MarkBody text={annotation.body} mentions={annotation.mentions} viewerId={review.me} clamped />
                </span>
                {!annotation.onCurrentRevision && (
                  <span
                    className="text-muted-foreground mt-0.5 block text-[11px] italic"
                    title={t('annotations.earlierRevisionHint')}
                    data-testid="annotations-summary-earlier"
                  >
                    {annotation.revisionNumber
                      ? t('annotations.earlierRevision', { number: annotation.revisionNumber })
                      : t('annotations.earlierRevisionUnnumbered')}
                  </span>
                )}
              </span>
            </button>
          ))
          )}
        </InspectorGroup>
      </div>
      {ready && earlier}
      {ready && protocol && <div className="mt-2 flex justify-end">{protocol}</div>}
    </InspectorSection>
  )
}
