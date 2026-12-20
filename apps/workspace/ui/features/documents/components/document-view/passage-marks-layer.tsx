'use client'

import { type JSX, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { Passage } from '@/lib/annotations/passage-wire'
import { isLive } from '@/lib/annotations/types'
import { cn } from '@/lib/utils'
import { COMMENT_PIN_ON_POINT, CommentPin } from '@/components/ui/comment-pin'
import type { PassageMark, PassageMarks } from '../../hooks/use-passage-marks'
import { findPassage, offsetAtPoint, rangeOf, textNodesOf, type TextSpan } from '../../lib/passage-anchor'
import { DraftCard, ThreadCard } from '../review/thread-card'
import { markInk } from '../review/review-page-layer/page-marks'

const SHOWN = 'passage-mark-shown'
const OPEN = 'passage-marks'
const CLOSED = 'passage-marks-closed'
const CARD_WIDTH = 448
const EDGE = 8

interface Placed {
  span: TextSpan
  range: Range
  left: number
  end: { x: number; y: number; bottom: number }
}

function placeOn(root: HTMLElement, layer: HTMLElement, text: string, passage: Passage): Placed | null {
  const span = findPassage(text, passage)
  const range = span && rangeOf(root, span)
  if (!span || !range) return null
  const origin = layer.getBoundingClientRect()
  const rects = typeof range.getClientRects === 'function' ? Array.from(range.getClientRects()) : []
  const first = rects[0] ?? range.getBoundingClientRect()
  const last = rects[rects.length - 1] ?? first
  return {
    span,
    range,
    left: first.left - origin.left,
    end: { x: last.right - origin.left, y: last.top - origin.top, bottom: last.bottom - origin.top },
  }
}

function usePlaced(marks: readonly PassageMark[], draft: Passage | null, sourceRef: RefObject<HTMLElement | null>, layerRef: RefObject<HTMLElement | null>) {
  const [placed, setPlaced] = useState<{ marks: Map<string, Placed>; draft: Placed | null; width: number }>({ marks: new Map(), draft: null, width: 0 })
  useLayoutEffect(() => {
    const root = sourceRef.current
    const layer = layerRef.current
    if (!root || !layer) return
    const place = () => {
      const { text } = textNodesOf(root)
      const found = new Map<string, Placed>()
      for (const mark of marks) {
        const at = placeOn(root, layer, text, mark.passage)
        if (at) found.set(mark.id, at)
      }
      setPlaced({ marks: found, draft: draft && placeOn(root, layer, text, draft), width: layer.getBoundingClientRect().width })
    }
    place()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
    observer?.observe(root)
    root.addEventListener('scroll', place)
    return () => {
      observer?.disconnect()
      root.removeEventListener('scroll', place)
    }
  }, [marks, draft, sourceRef, layerRef])
  return placed
}

function useHighlights(marks: readonly PassageMark[], placed: ReadonlyMap<string, Placed>, shown: Range | null) {
  useEffect(() => {
    const highlights = typeof CSS === 'undefined' ? undefined : CSS.highlights
    if (!highlights || typeof Highlight === 'undefined') return
    const rangesOf = (live: boolean) =>
      marks.flatMap((mark) => {
        const range = placed.get(mark.id)?.range
        return range && range !== shown && isLive(mark) === live ? [range] : []
      })
    highlights.set(OPEN, new Highlight(...rangesOf(true)))
    highlights.set(CLOSED, new Highlight(...rangesOf(false)))
    highlights.set(SHOWN, new Highlight(...(shown ? [shown] : [])))
    return () => {
      for (const name of [OPEN, CLOSED, SHOWN]) highlights.delete(name)
    }
  }, [marks, placed, shown])
}

/** The Anmerkungen of a text file on its words: each quoted passage washed in paper ink with its number at its end, a click on it opens its thread below it. */
export function PassageMarksLayer({ marks, sourceRef }: { marks: PassageMarks; sourceRef: RefObject<HTMLElement | null> }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const layerRef = useRef<HTMLDivElement | null>(null)
  const cardRef = useRef<HTMLDivElement | null>(null)
  const { review } = marks
  const draft = review.draft?.passage ?? null
  const placed = usePlaced(marks.marks, draft, sourceRef, layerRef)
  const selected = marks.marks.find((mark) => mark.id === review.selectedId) ?? null
  const shown = draft ? placed.draft : selected ? (placed.marks.get(selected.id) ?? null) : null
  useHighlights(marks.marks, placed.marks, shown?.range ?? null)

  const { select } = review
  useEffect(() => {
    const root = sourceRef.current
    if (!root) return
    const onClick = (event: MouseEvent) => {
      if (!document.getSelection()?.isCollapsed) return
      const offset = offsetAtPoint(root, event.clientX, event.clientY)
      if (offset === null) return
      const hit = [...placed.marks].find(([, at]) => at.span.start <= offset && offset < at.span.end)
      if (hit) select(hit[0])
    }
    root.addEventListener('click', onClick)
    return () => root.removeEventListener('click', onClick)
  }, [placed.marks, select, sourceRef])

  const missing = marks.marks.filter((mark) => !placed.marks.has(mark.id))
  const cardLeft = shown ? Math.max(EDGE, Math.min(shown.left, placed.width - CARD_WIDTH - EDGE)) : EDGE
  const cardTop = shown ? shown.end.bottom + EDGE : EDGE
  const opened = review.draft && draft ? 'draft' : (selected?.id ?? null)
  useEffect(() => {
    if (opened) cardRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [opened, cardTop])
  const card =
    review.draft && draft ? (
      <DraftCard review={review} draft={review.draft} placement="detached" />
    ) : selected ? (
      <ThreadCard key={selected.id} review={review} annotation={selected} placement="detached" canPickAssignee={review.canAnnotate} />
    ) : null

  return (
    <div ref={layerRef} className="pointer-events-none absolute inset-0" data-testid="passage-marks">
      {marks.marks.map((mark) => {
        const at = placed.marks.get(mark.id)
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
            style={{ left: at.end.x, top: at.end.y + 4 }}
            aria-label={t('review.pinLabelIssue', { number: mark.number })}
            aria-pressed={mark.id === review.selectedId}
            data-testid={`passage-mark-${mark.number}`}
            onClick={() => select(mark.id === review.selectedId ? null : mark.id)}
          />
        )
      })}
      {card && (
        <div
          ref={cardRef}
          className="pointer-events-auto absolute z-30 w-[min(28rem,calc(100%-1rem))] [&>[data-review-card]]:w-full"
          style={{ left: cardLeft, top: cardTop }}
        >
          {card}
        </div>
      )}
      {missing.length > 0 && (
        <p className="text-muted-foreground pointer-events-auto absolute inset-x-0 top-full mt-2 flex flex-wrap items-center gap-1.5 px-1 text-xs">
          {t('preview.passageMissing')}
          {missing.map((mark) => (
            <button
              key={mark.id}
              type="button"
              className="hover:text-foreground rounded-sm px-1 underline underline-offset-2"
              onClick={() => select(mark.id)}
              data-testid={`passage-mark-missing-${mark.number}`}
            >
              {t('review.pinLabelIssue', { number: mark.number })}
            </button>
          ))}
        </p>
      )}
    </div>
  )
}
