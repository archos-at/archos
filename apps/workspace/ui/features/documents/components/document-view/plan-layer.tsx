'use client'

import { useEffect, useRef, type JSX, type ReactNode, type RefObject } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Lingers } from '@/components/motion/lingers'
import { FloatingNote, FloatingToolbar } from '@/components/ui/floating-toolbar'
import type { AnnotationView } from '@/lib/annotations/types'
import { useTranslations } from '@/i18n'
import { useBackCloses } from '@/hooks/use-back-closes'
import { filesCopy } from '@/i18n/namespaces/files'
import { useReviewCalibration, type ReviewCalibration } from '../../hooks/use-review-calibration'
import type { DocumentReview } from '../../hooks/use-document-review'
import { usePageInk } from '../../hooks/use-page-ink'
import { useSheetView } from '../../hooks/use-sheet-view'
import { usePlanTags } from '../../hooks/use-plan-tags'
import { pageWideRatio } from '../../lib/sheet-snap'
import { InlineMarkPeek } from '../inline-mark-peek'
import { CalibrationPageLayer } from '../review/calibration-page-layer'
import { useCopyLink } from '../review/document-review/copy-link'
import { revealAbove, SHOWN_MEASURE_SELECTOR } from '../review/document-review/reveal-above'
import { ScaleControl } from '../review/measure/scale-control'
import type { SheetMenuHost } from '../review/review-page-layer/sheet-menu'
import { ReviewPageLayer } from '../review/review-page-layer'
import { CARD_CLOSE, DraftCard, ThreadCard, type CardPlacement } from '../review/thread-card'
import type { AnswerOnPlan } from '@/shared/cards/answer-places'
import { AnswerPlacesLayer } from './plan-answer'
import { PlanFrameLayer, type PlanFrame } from './plan-frame'

export interface PlanLayerProps {
  review: DocumentReview
  documentName: string
  canPickAssignee: boolean
  linkBase: string | null
  cardsBeside: boolean
  covered?: boolean
  uncover?: () => void
  meetingBlock?: (annotation: AnnotationView) => ReactNode
  frame: PlanFrame
  answer: AnswerOnPlan | null
  /** An answer's places show or a change is open: every pin but the open one steps back. */
  quiet?: boolean
  menu?: SheetMenuHost | null
}

export function usePlanCalibration(review: DocumentReview): ReviewCalibration {
  const calibration = useReviewCalibration(review, { eager: review.canMeasure })
  const { refresh } = review.tape
  useEffect(() => {
    refresh()
  }, [calibration.calibrations, refresh])
  return calibration
}

function usePlanCard({ review, canPickAssignee, linkBase, meetingBlock }: PlanLayerProps) {
  const { copyLink } = useCopyLink({ popoutHref: linkBase, documentId: review.documentId })
  const selected = review.annotations.find((annotation) => annotation.id === review.selectedId) ?? null
  return (placement: CardPlacement): JSX.Element | null => {
    if (review.draft) {
      return <DraftCard key={review.draft.answer?.messageId ?? 'draft'} review={review} draft={review.draft} placement={placement} />
    }
    if (!selected) return null
    return (
      <ThreadCard
        key={selected.id}
        review={review}
        annotation={selected}
        placement={placement}
        canPickAssignee={canPickAssignee}
        onCopyLink={copyLink}
        meetingBlock={meetingBlock?.(selected)}
      />
    )
  }
}

export function PlanPageLayer({
  page,
  calibration,
  ...props
}: PlanLayerProps & { page: number; calibration: ReviewCalibration }): JSX.Element {
  const { review, cardsBeside, frame, covered, uncover } = props
  const card = usePlanCard(props)
  const { anchor, tags, size, taken } = usePlanTags({ page, review: { ...review, older: !review.revisions.isCurrent } })
  const answered = [...(props.answer?.places ?? []), ...(props.answer?.rings ?? [])].some((place) => place.page === page)
  const { ink, read } = usePageInk(anchor, { wanted: answered, taken, aspect: size.width > 0 ? size.height / size.width : 1 })
  const view = useSheetView(anchor, { wanted: answered, size })
  return (
    <>
      <span ref={anchor} aria-hidden className="pointer-events-none absolute inset-0" />
      <CalibrationPageLayer page={page} calibration={calibration} />
      <PlanFrameLayer page={page} frame={frame} />
      <ReviewPageLayer
        page={page}
        review={review}
        focused
        onAsk={(region) => frame.ask(region, 'word')}
        onRegionDrawn={(region) => frame.drawnWithWord('annotated', region)}
        blocked={calibration.setting}
        tags={tags}
        quiet={props.quiet}
        lens={false}
        menu={props.menu}
        onPinCovered={covered ? uncover : undefined}
        renderThread={
          cardsBeside ? ({ placement }) => (review.draft && review.draft.page !== page ? null : card(placement)) : undefined
        }
      />
      <AnswerPlacesLayer page={page} answer={props.answer} size={size} ink={ink} ready={read} view={view} />
      <InlineMarkPeek page={page} review={review} />
    </>
  )
}

const WELL_SELECTOR = '[data-testid="file-preview-well"]'
const VIEW_SELECTOR = '[data-testid="document-view"]'

const pinOf = (well: HTMLElement | null, mark: string | null): HTMLElement | null =>
  (mark &&
    Array.from(well?.querySelectorAll<HTMLElement>('[data-annotation-id]') ?? [])
      .find((pin) => pin.dataset.annotationId === mark)
      ?.querySelector<HTMLElement>('button')) ||
  null

function useSheetFocus(sheet: RefObject<HTMLElement | null>, open: boolean, mark: string | null, drafting: boolean): void {
  const viaKeys = useRef(false)
  const drafted = useRef(drafting)
  const shown = useRef<{ mark: string | null; well: HTMLElement | null } | null>(null)
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      viaKeys.current = event.target instanceof Element && event.target.closest(VIEW_SELECTOR) !== null
    }
    const pointer = () => {
      viaKeys.current = false
    }
    document.addEventListener('keydown', keys, true)
    document.addEventListener('pointerdown', pointer, true)
    return () => {
      document.removeEventListener('keydown', keys, true)
      document.removeEventListener('pointerdown', pointer, true)
    }
  }, [])
  useEffect(() => {
    const set = drafted.current && !drafting && mark !== null
    drafted.current = drafting
    if (open) {
      shown.current = { mark, well: sheet.current?.closest<HTMLElement>(WELL_SELECTOR) ?? null }
      if (set) pinOf(shown.current.well, mark)?.focus({ preventScroll: true })
      else if (!drafting && viaKeys.current) sheet.current?.querySelector<HTMLElement>('[data-review-card]')?.focus({ preventScroll: true })
      return
    }
    const was = shown.current
    shown.current = null
    const active = document.activeElement
    if (!was || (active && active !== document.body && document.contains(active))) return
    const back = pinOf(was.well, was.mark) ?? was.well
    back?.focus({ preventScroll: true })
  }, [sheet, open, mark, drafting])
}

/** Down, the way it came. */
const SHEET_LEAVES: Keyframe = { translate: '0 1rem' }

export function PlanCardSheet(props: PlanLayerProps): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const { review, documentName, cardsBeside, covered } = props
  const card = usePlanCard(props)
  const { draft, select, selectedId, setDraft } = review
  const shown = !cardsBeside && Boolean(draft || selectedId)
  const open = shown && !covered
  const sheet = useRef<HTMLElement | null>(null)
  useSheetFocus(sheet, open, selectedId, Boolean(draft))
  const close = (): void => (draft ? setDraft(null) : select(null))
  useBackCloses(open, close)
  useEffect(() => {
    if (!open) return
    let restore = () => {}
    const frame = setTimeout(() => {
      const shown = document.querySelector<HTMLElement>(SHOWN_MEASURE_SELECTOR)
      if (sheet.current && shown) restore = revealAbove(shown, sheet.current.getBoundingClientRect().top)
    }, 350)
    return () => {
      clearTimeout(frame)
      restore()
    }
  }, [open, selectedId])
  if (!shown) return null
  return (
    <Lingers
      as="section"
      leaving={SHEET_LEAVES}
      ref={sheet}
      hidden={covered}
      aria-label={documentName}
      data-testid="review-card-sheet"
      data-stage-cover=""
      className="bg-card border-base animate-in slide-in-from-bottom-4 fade-in-0 duration-base ease-entrance absolute inset-x-0 bottom-0 z-30 flex max-h-[min(75%,36rem)] flex-col rounded-t-overlay border-t pb-[env(safe-area-inset-bottom)] shadow-lg motion-reduce:animate-none"
    >
      <Button
        variant="ghost"
        size="icon"
        className={CARD_CLOSE}
        onClick={close}
        aria-label={t(draft ? 'review.discardDraft' : 'review.closeThread')}
        data-testid="review-card-sheet-close"
      >
        <X className="size-4" aria-hidden />
      </Button>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{card('docked')}</div>
    </Lingers>
  )
}

function useTrouble(tape: DocumentReview['tape']): string | null {
  const t = useTranslations(filesCopy)
  if (tape.phase === 'failed') return t('review.measure.failed')
  if (tape.phase === 'refused') return t(`review.measure.refused.${tape.refusal?.code ?? 'other'}`)
  return null
}

export function PlanMeasure({
  review,
  page,
  calibration,
  lead = null,
}: {
  review: DocumentReview
  page: number
  calibration: ReviewCalibration
  lead?: ReactNode
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const { tape } = review
  const shownPage = tape.page ?? page
  const { load } = tape
  useEffect(() => {
    load(shownPage)
  }, [load, shownPage])
  const trouble = useTrouble(tape)
  const valueShown = tape.reading !== null || tape.provisional !== null
  const doubt = tape.unscaled(shownPage) || (tape.doubtful && valueShown) || calibration.open
  if (!doubt && !trouble) return null
  return (
    <div className="flex flex-col items-center gap-1.5">
      {doubt && (
        <FloatingToolbar className="pointer-events-auto" data-testid="plan-scale-line">
          <ScaleControl
            calibration={calibration}
            page={shownPage}
            estimatedRatio={pageWideRatio(tape.scaleOf(shownPage))}
            label={t('review.measure.checkScale')}
            lead={lead}
          />
        </FloatingToolbar>
      )}
      {trouble && !calibration.setting && (
        <FloatingNote
          role="alert"
          data-testid="review-tool-hint"
          data-phase={tape.phase}
          data-code={tape.refusal?.code}
          title={tape.refusal ? [tape.refusal.reason, tape.refusal.remedy].filter(Boolean).join(' ') : undefined}
        >
          {trouble}
        </FloatingNote>
      )}
    </div>
  )
}
