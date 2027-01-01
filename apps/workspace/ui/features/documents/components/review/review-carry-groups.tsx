'use client'

import { Arrival } from '@/components/motion/height-arrival'
import { PresentRows } from '@/components/motion/presence-list'
import { GlyphSwap } from '@/components/motion/swap'
import { useState, type JSX, type ReactNode } from 'react'
import { ChevronRight, Clock, GitCompare, History, UserRound } from 'lucide-react'
import { BrandMarkIcon } from '@/components/ui/brand-mark-icon'
import NextLink from 'next/link'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible'
import { CommentPin } from '@/components/ui/comment-pin'
import { Spinner } from '@/components/ui/spinner'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { isAgentKind } from '@/lib/agent-kind'
import type { AnnotationView, CarryTargetView } from '@/lib/annotations/types'
import type { RevisionRef } from '@/lib/documents/revision-links'
import { formatShortDay } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { CarriedGroup, DocumentReview } from '../../hooks/use-document-review'
import { compareFromReviewHref } from '../../lib/revision-links'
import { markWordKey } from '../../lib/mark-word'
import { MarkBody } from './mark-body'
import { markInk } from './review-page-layer'

export type CheckFixed = (marks: readonly AnnotationView[], from: RevisionRef | null) => void

function CheckFixedButton({
  review,
  marks,
  from,
  onCheckFixed,
}: {
  review: DocumentReview
  marks: readonly AnnotationView[]
  from: RevisionRef | null
  onCheckFixed: CheckFixed
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const { agent } = review
  const target = from?.id ?? review.documentId
  const running = agent.asks.some((ask) => ask.status === 'thinking' && ask.checkFixed?.documentId === target)
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="h-6 shrink-0 gap-1 px-2 text-xs pointer-coarse:h-11"
      disabled={agent.busy}
      aria-label={running ? undefined : t('review.checkFixed.action')}
      data-testid={from ? 'review-check-fixed-from' : 'review-check-fixed-earlier'}
      onClick={() => onCheckFixed(marks, from)}
    >
      <GlyphSwap name={running ? 'running' : 'idle'}>
        {running ? <Spinner size="sm" /> : <BrandMarkIcon className="size-3" aria-hidden />}
      </GlyphSwap>
      {running ? t('review.checkFixed.running') : t('review.checkFixed.short')}
    </Button>
  )
}

function useCarrying(review: DocumentReview) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const carry = async (marks: readonly AnnotationView[]) => {
    setBusy(true)
    setFailed(false)
    const { failed: missed } = await review.carryAll(marks)
    setFailed(missed > 0)
    setBusy(false)
  }
  return { busy, failed, carry }
}

function CarryAllButton({ busy, onCarry, testId }: { busy: boolean; onCarry: () => void; testId: string }): JSX.Element {
  const t = useTranslations(filesCopy)
  return (
    <Button type="button" variant="ghost" size="sm" className="h-6 shrink-0 px-2 text-xs pointer-coarse:h-11" disabled={busy} data-testid={testId} onClick={onCarry}>
      {t('review.carryAll')}
    </Button>
  )
}

function CarryLine({ title, actions }: { title: ReactNode; actions: ReactNode }): JSX.Element {
  return (
    <div className="flex flex-wrap items-center gap-x-1 gap-y-0.5">
      {title}
      <span className="ml-auto flex items-center">{actions}</span>
    </div>
  )
}

export function EarlierBar({ review, onCheckFixed }: { review: DocumentReview; onCheckFixed?: CheckFixed }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const { busy, failed, carry } = useCarrying(review)
  const marks = review.annotations.filter((annotation) => !annotation.onCurrentRevision && annotation.carryTarget)
  const bar = marks.length === 0 ? null : (
    <div className="bg-muted mx-0.5 mb-2 rounded-surface px-2.5 py-1.5" data-testid="review-earlier-bar">
      <CarryLine
        title={
          <span className="text-foreground flex min-w-0 items-center gap-2 text-xs font-medium tabular-nums">
            <History className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
            {t('review.earlierOpen', { count: marks.length })}
          </span>
        }
        actions={
          <>
            <CarryAllButton busy={busy} testId="review-carry-all-earlier" onCarry={() => void carry(marks)} />
            {onCheckFixed && <CheckFixedButton review={review} marks={marks} from={null} onCheckFixed={onCheckFixed} />}
          </>
        }
      />
      <Arrival>
        {failed && <p className="text-destructive text-[11px] leading-4">{t('review.carryFailed')}</p>}
      </Arrival>
    </div>
  )
  return <Arrival>{bar}</Arrival>
}

function AgentVerdict({ annotation, viewerId }: { annotation: AnnotationView; viewerId: string | null }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const newest = annotation.replies.at(-1)
  if (!isAgentKind(newest?.authorKind)) return null
  return (
    <span className="text-muted-foreground mt-1 flex gap-1 text-xs leading-4" data-testid="review-carried-verdict">
      <BrandMarkIcon className="mt-0.5 size-3 shrink-0" aria-hidden />
      <span className="line-clamp-3 min-w-0">
        <span className="sr-only">{t('review.checkFixed.verdict')}: </span>
        <MarkBody text={newest.body} mentions={newest.mentions} viewerId={viewerId} clamped />
      </span>
    </span>
  )
}

export function CarriedFrom({
  review,
  group,
  onCheckFixed,
}: {
  review: DocumentReview
  group: CarriedGroup
  onCheckFixed?: CheckFixed
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const { busy, failed, carry } = useCarrying(review)
  const [unfolded, setUnfolded] = useState(false)
  const [resolveFailed, setResolveFailed] = useState(false)
  const resolve = async (annotation: AnnotationView) => {
    setResolveFailed(false)
    await review.resolveCarried(annotation).catch(() => setResolveFailed(true))
  }
  const carryable = group.annotations.filter((annotation) => annotation.carryTarget)
  const carryWords = (annotation: AnnotationView, target: CarryTargetView) =>
    target.documentId === review.documentId
      ? { label: t('review.carry'), aria: t('review.carryMark', { number: annotation.number }) }
      : {
          label: t('review.carryTo', { name: target.documentName }),
          aria: t('review.carryMarkTo', { number: annotation.number, name: target.documentName }),
        }
  const compare = typeof window === 'undefined' ? null : compareFromReviewHref(window.location, review.documentId, group.from.id)
  return (
    <Collapsible asChild open={unfolded}>
      <section data-testid="review-carried-group" aria-label={t('review.carriedGroup', { name: group.from.filename })} className="pt-3 pb-1">
        <div>
          <CarryLine
            title={
              <button
                type="button"
                aria-expanded={unfolded}
                data-testid="review-carried-toggle"
                data-attr="review-carried-toggle"
                onClick={() => setUnfolded((open) => !open)}
                className={cn(
                  'text-muted-foreground hover:text-foreground flex min-h-5 min-w-0 flex-1 items-center gap-2 text-left text-xs font-medium focus-visible:underline pointer-coarse:min-h-11',
                  unfolded && 'basis-full'
                )}
              >
                <span className="min-w-0 flex-1">{t('review.carriedLine', { count: group.annotations.length, name: group.from.filename })}</span>
                <ChevronRight className={cn('size-3.5 shrink-0 transition-transform duration-quick ease-out motion-reduce:transition-none', unfolded && 'rotate-90')} aria-hidden />
              </button>
            }
            actions={
              unfolded && (
                <>
                  {carryable.length > 0 && <CarryAllButton busy={busy} testId="review-carry-all-from" onCarry={() => void carry(carryable)} />}
                  {onCheckFixed && carryable.length > 0 && <CheckFixedButton review={review} marks={carryable} from={group.from} onCheckFixed={onCheckFixed} />}
                </>
              )
            }
          />
        </div>
        {group.load === 'error' && (
          <div className="space-y-2 px-2.5 pb-2" data-testid="review-carried-error">
            <p className="text-muted-foreground text-[11px] leading-4">{t('review.carriedLoadError', { name: group.from.filename })}</p>
            <Button type="button" variant="secondary" size="sm" className="h-7 text-xs" data-attr="review-carried-retry" onClick={review.retryCarried}>
              {t('annotations.retry')}
            </Button>
          </div>
        )}
        <CollapsibleContent>
          <div className="space-y-1 px-2.5 pb-1">
            <p className="text-muted-foreground text-[11px] leading-4">{t('review.carriedGroupHint')}</p>
            {compare && (
              <NextLink
                href={compare}
                className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-[11px] underline underline-offset-2"
                data-testid="review-compare-revisions"
              >
                <GitCompare className="size-3" aria-hidden />
                {t('review.compareRevisions')}
              </NextLink>
            )}
          </div>
          <ul className="space-y-0.5 px-0.5 pb-1">
            <PresentRows>
              {group.annotations.map((annotation) => (
                <li key={annotation.id} className="flex gap-3 rounded-control px-2.5 py-2" data-testid="review-carried-row">
                  <span className="pt-0.5">
                    <CommentPin as="span" number={annotation.number} color={markInk(annotation)} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="text-foreground line-clamp-2 text-sm leading-5">
                      <MarkBody text={annotation.body} mentions={annotation.mentions} viewerId={review.me} clamped />
                    </span>
                    <span className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs">
                      <span className="whitespace-nowrap">{t(markWordKey(annotation))}</span>
                      {t('review.page', { page: annotation.page })}
                      {annotation.assigneeName && (
                        <span className="inline-flex min-w-0 items-center gap-0.5 whitespace-nowrap">
                          <UserRound className="size-3 shrink-0" aria-hidden />
                          <span className="truncate">{annotation.assigneeName}</span>
                        </span>
                      )}
                      {annotation.dueOn && (
                        <span className="inline-flex items-center gap-0.5 whitespace-nowrap">
                          <Clock className="size-3" aria-hidden />
                          {formatShortDay(annotation.dueOn, locale)}
                        </span>
                      )}
                    </span>
                    <AgentVerdict annotation={annotation} viewerId={review.me} />
                    {annotation.carryTarget && (
                      <span className="mt-1.5 flex flex-wrap gap-1.5">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          className="h-7 text-xs"
                          disabled={busy}
                          data-testid="review-carry-from"
                          aria-label={carryWords(annotation, annotation.carryTarget).aria}
                          onClick={() => void carry([annotation])}
                        >
                          {carryWords(annotation, annotation.carryTarget).label}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs"
                          disabled={busy}
                          data-testid="review-resolve-from"
                          aria-label={t('review.checkFixed.resolveMark', { number: annotation.number, name: group.from.filename })}
                          onClick={() => void resolve(annotation)}
                        >
                          {t('review.checkFixed.resolve')}
                        </Button>
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </PresentRows>
          </ul>
        </CollapsibleContent>
        <Arrival>
          {failed && <p className="text-destructive px-2.5 pb-2 text-[11px] leading-4">{t('review.carryFailed')}</p>}
        </Arrival>
        <Arrival>
          {resolveFailed && <p className="text-destructive px-2.5 pb-2 text-[11px] leading-4">{t('review.checkFixed.resolveFailed')}</p>}
        </Arrival>
      </section>
    </Collapsible>
  )
}
