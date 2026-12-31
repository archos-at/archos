'use client'

import { useRef, useState, type JSX, type ReactNode, type Ref } from 'react'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { isLive } from '@/lib/annotations/types'
import { cn } from '@/lib/utils'
import { Lingers } from '@/components/motion/lingers'
import { COMMENT_PIN_ON_POINT, CommentPin } from '@/components/ui/comment-pin'
import type { PassageMarks } from '../../hooks/use-passage-marks'
import { useCopyLink } from '../review/document-review/copy-link'
import { DraftCard, ThreadCard } from '../review/thread-card'
import { markInk } from '../review/review-page-layer/page-marks'
import { useCardInView } from './use-card-in-view'

const CARD_WIDTH = 448
const EDGE = 8

/** Where the words of an Anmerkung stand on the layer: where they begin, where its pin goes, and the foot its card hangs from. */
export interface PassageSpot {
  readonly left: number
  readonly pin: { readonly x: number; readonly y: number }
  readonly foot: number
}

/** The pins and the open card of Anmerkungen on words, once the text they stand on has said where those words are. */
export function PassageThreads({
  layerRef,
  marks,
  spots,
  draftSpot,
  isPlaced,
  width,
  linkBase,
  children,
}: {
  layerRef?: Ref<HTMLDivElement>
  marks: PassageMarks
  spots: ReadonlyMap<string, PassageSpot>
  draftSpot: PassageSpot | null
  isPlaced: boolean
  width: number
  linkBase: string | null
  children?: ReactNode
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const cardRef = useRef<HTMLElement | null>(null)
  const { review } = marks
  const { select } = review
  const { copyLink } = useCopyLink({ popoutHref: linkBase, documentId: review.documentId })
  const draft = review.draft?.passage ?? null
  const selected = marks.marks.find((mark) => mark.id === review.selectedId) ?? null
  const known = draft ? draftSpot : selected ? (spots.get(selected.id) ?? null) : null
  const [stood, setStood] = useState<PassageSpot | null>(null)
  if (known && known !== stood) setStood(known)
  const shown = known ?? (isPlaced ? null : stood)
  const cardLeft = shown ? Math.max(EDGE, Math.min(shown.left, width - CARD_WIDTH - EDGE)) : EDGE
  const cardTop = shown ? shown.foot + EDGE : EDGE
  const opened = review.draft && draft ? 'draft' : (selected?.id ?? null)
  useCardInView(cardRef, { opened, timesSought: review.timesSought, isPlaced })
  const card =
    review.draft && draft ? (
      <DraftCard review={review} draft={review.draft} placement="detached" />
    ) : selected ? (
      <ThreadCard
        key={selected.id}
        review={review}
        annotation={selected}
        placement="detached"
        canPickAssignee={review.canAnnotate}
        onCopyLink={copyLink}
      />
    ) : null

  return (
    <div ref={layerRef} className="pointer-events-none absolute inset-0" data-testid="passage-marks">
      {marks.marks.map((mark) => {
        const at = spots.get(mark.id)
        if (!at) return null
        return (
          <CommentPin
            key={mark.id}
            number={mark.number}
            color={markInk(mark)}
            proposed={mark.status === 'proposed'}
            done={!isLive(mark)}
            active={mark.id === review.selectedId}
            className={cn('pointer-events-auto absolute', COMMENT_PIN_ON_POINT)}
            style={{ left: at.pin.x, top: at.pin.y }}
            aria-label={t('review.pinLabelIssue', { number: mark.number })}
            aria-pressed={mark.id === review.selectedId}
            data-testid={`passage-mark-${mark.number}`}
            onClick={() => select(mark.id === review.selectedId ? null : mark.id)}
          />
        )
      })}
      {card && (
        <Lingers
          key={opened}
          ref={cardRef}
          className={cn(
            'pointer-events-auto absolute z-30 scroll-my-2 w-[min(28rem,calc(100%-1rem))] [&>[data-review-card]]:w-full',
            !shown && !isPlaced && 'opacity-0'
          )}
          style={{ left: cardLeft, top: cardTop }}
        >
          {card}
        </Lingers>
      )}
      {children}
    </div>
  )
}

/** The Anmerkungen whose words nobody finds in the text any more: named, so their threads stay reachable. */
export function MissingMarks({ marks, spots, className }: { marks: PassageMarks; spots: Pick<ReadonlyMap<string, unknown>, 'has'>; className?: string }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const missing = marks.marks.filter((mark) => !spots.has(mark.id))
  if (missing.length === 0) return null
  return (
    <p className={cn('text-muted-foreground flex flex-wrap items-center gap-1.5 text-xs', className)}>
      {t('preview.passageMissing')}
      {missing.map((mark) => (
        <button
          key={mark.id}
          type="button"
          className="hover:text-foreground rounded-sm px-1 underline underline-offset-2 pointer-coarse:min-h-11"
          onClick={() => marks.review.select(mark.id)}
          data-attr="passage-mark-missing"
          data-testid={`passage-mark-missing-${mark.number}`}
        >
          {t('review.pinLabelIssue', { number: mark.number })}
        </button>
      ))}
    </p>
  )
}
