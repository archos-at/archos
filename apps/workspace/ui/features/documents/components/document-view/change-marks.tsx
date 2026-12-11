'use client'

import { useLayoutEffect, useRef, useState, type JSX, type PointerEvent, type RefObject } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslations } from '@/i18n'
import { documentChangesCopy } from '@/i18n/namespaces/document-changes'
import type { ChangeView, RevisionFactsView } from '@/lib/drawing-reviews/changes-wire'
import { cn } from '@/lib/utils'
import { marksOn, WORDS_FROM_PX, type ChangePage } from '../../lib/revision-change-list'
import { useReasonWords } from '../review/revision-changes/reason-words'
import type { PlanChanges } from './use-plan-changes'

const MARK_MIN_PX = 12
const INK_SPAN = 10_000
const DRAG_PX = 4

function useLayerWidth(): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    setWidth(node.getBoundingClientRect().width)
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  return [ref, width]
}

/** One page's change marks: a patch over each change, its earlier ink once opened, or on a redrawn page why it shows none. */
export function ChangeMarks({
  page,
  changes,
  revision,
  inert,
}: {
  page: number
  changes: Pick<PlanChanges, 'pages' | 'selected' | 'select'>
  revision: Pick<RevisionFactsView, 'number' | 'olderNumber'> | null
  inert: boolean
}): JSX.Element | null {
  const entry = changes.pages.find((one) => one.page === page)
  if (!entry) return null
  if (entry.word === 'redrawn') return <RedrawnNotice entry={entry} revision={revision} />
  const marks = marksOn(changes.pages, page)
  if (marks.length === 0) return null
  return <PageMarks page={page} marks={marks} selected={changes.selected} select={changes.select} inert={inert} />
}

function PageMarks({
  page,
  marks,
  selected,
  select,
  inert,
}: {
  page: number
  marks: readonly ChangeView[]
  selected: ChangeView | null
  select: PlanChanges['select']
  inert: boolean
}): JSX.Element {
  const t = useTranslations(documentChangesCopy)
  const [ref, width] = useLayerWidth()
  const wordy = width >= WORDS_FROM_PX
  const opened = selected?.page === page ? selected : null
  const pressedAt = useRef<{ x: number; y: number } | null>(null)
  const press = (event: PointerEvent) => {
    pressedAt.current = { x: event.clientX, y: event.clientY }
  }
  const dragged = (event: { clientX: number; clientY: number }): boolean => {
    const from = pressedAt.current
    pressedAt.current = null
    return from !== null && Math.hypot(event.clientX - from.x, event.clientY - from.y) > DRAG_PX
  }
  return (
    <div ref={ref} className="absolute inset-0" data-testid="change-marks" data-page={page} data-inert={inert || undefined}>
      {opened && opened.inkBefore.length > 0 && <InkBefore change={opened} />}
      {marks.map((change) => {
        const fire = change.guard === 'fire_rating'
        const words = fire ? t('mark.fireRating', { words: change.words }) : change.words
        return (
          <Tooltip key={change.id}>
            <TooltipTrigger asChild>
              <button
                type="button"
                tabIndex={inert ? -1 : 0}
                aria-label={words}
                aria-current={opened?.id === change.id}
                data-guard={change.guard ?? undefined}
                data-frame-through
                data-testid="change-mark"
                data-attr="document-change-mark"
                onPointerDown={press}
                onClick={(event) => {
                  const moved = dragged(event)
                  if (event.detail === 0 || !moved) select(change.id, 'mark')
                }}
                className={cn(
                  'change-mark focus-visible:ring-ring/60 absolute outline-none focus-visible:ring-2',
                  inert ? 'pointer-events-none' : 'pointer-events-auto cursor-pointer'
                )}
                style={{
                  left: `${change.newerBox.x * 100}%`,
                  top: `${change.newerBox.y * 100}%`,
                  width: `${change.newerBox.w * 100}%`,
                  height: `${change.newerBox.h * 100}%`,
                  minWidth: MARK_MIN_PX,
                  minHeight: MARK_MIN_PX,
                }}
              >
                <span
                  aria-hidden
                  data-testid="change-mark-label"
                  className="change-mark-label rounded-control absolute bottom-full z-[25] left-0 mb-0.5 max-w-64 truncate px-1 py-px text-[11px] leading-4 font-medium whitespace-nowrap"
                >
                  {wordy ? t('mark.words', { words: change.words }) : t('mark.short')}
                </span>
              </button>
            </TooltipTrigger>
            {!wordy && (
              <TooltipContent tone="paper" side="top" data-testid="change-mark-words">
                {words}
              </TooltipContent>
            )}
          </Tooltip>
        )
      })}
    </div>
  )
}

function InkBefore({ change }: { change: Pick<ChangeView, 'id' | 'inkBefore'> }): JSX.Element {
  return (
    <svg
      aria-hidden
      data-testid="change-ink-before"
      className="pointer-events-none absolute inset-0 size-full"
      viewBox={`0 0 ${INK_SPAN} ${INK_SPAN}`}
      preserveAspectRatio="none"
    >
      {change.inkBefore.map(([x1, y1, x2, y2], at) => (
        <line
          key={`${change.id}:${at}`}
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          className="change-ink-before"
          fill="none"
          strokeWidth={1.25}
          strokeDasharray="4 3"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  )
}

function RedrawnNotice({
  entry,
  revision,
}: {
  entry: ChangePage
  revision: Pick<RevisionFactsView, 'number' | 'olderNumber'> | null
}): JSX.Element {
  const words = useReasonWords(revision)
  const reason = entry.comparison.reasons.find((one) => one.reason === 'too_different')
  return (
    <div className="absolute inset-x-0 top-3 flex justify-center px-3">
      <p
        data-testid="change-redrawn"
        className="bg-card/95 text-foreground rounded-control max-w-md px-3 py-1.5 text-center text-sm shadow-sm"
      >
        {reason ? words(reason) : null}
      </p>
    </div>
  )
}
