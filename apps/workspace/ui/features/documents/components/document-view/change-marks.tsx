'use client'

import { useLayoutEffect, useMemo, useRef, useState, type JSX, type PointerEvent, type RefObject } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslations } from '@/i18n'
import { documentChangesCopy } from '@/i18n/namespaces/document-changes'
import type { AnnotationView } from '@/lib/annotations/types'
import type { ChangeView, RevisionFactsView } from '@/lib/drawing-reviews/changes-wire'
import { cn } from '@/lib/utils'
import { FOLD_COUNT_PX, layOutChangeLabels, PATCH_MIN_PX, type LabelLayout, type LabelSpot, type PxBox } from '../../lib/change-mark-layout'
import { drawnPins, type PinView } from '../../lib/drawn-pins'
import { marksOn, WORDS_FROM_PX, type ChangePage } from '../../lib/revision-change-list'
import { useReasonWords } from '../review/revision-changes/reason-words'
import type { PlanChanges } from './use-plan-changes'

const INK_SPAN = 10_000
const DRAG_PX = 4
const SETTLE_MS = 160

type Size = { width: number; height: number }
type MarkPin = { page: number; x: number; y: number }

export const markPins = (annotations: readonly AnnotationView[], view: Omit<PinView, 'page'>): MarkPin[] => {
  const { pins, ghosts } = drawnPins(annotations, { ...view, page: null })
  return [...pins, ...ghosts].map(({ page, x, y }) => ({ page, x, y }))
}

function useLayerSize(): [RefObject<HTMLDivElement | null>, Size] {
  const ref = useRef<HTMLDivElement | null>(null)
  const [size, setSize] = useState<Size>({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    const rect = node.getBoundingClientRect()
    setSize({ width: rect.width, height: rect.height })
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height || 0 }))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  return [ref, size]
}

/** One page's change marks: a patch over each change, its earlier ink once opened, or on a redrawn page why it shows none. */
export function ChangeMarks({
  page,
  changes,
  revision,
  pins,
  touch,
  inert,
}: {
  page: number
  changes: Pick<PlanChanges, 'pages' | 'selected' | 'select'>
  revision: Pick<RevisionFactsView, 'number' | 'olderNumber'> | null
  pins: readonly MarkPin[]
  touch: boolean
  inert: boolean
}): JSX.Element | null {
  const marks = useMemo(() => marksOn(changes.pages, page), [changes.pages, page])
  const entry = changes.pages.find((one) => one.page === page)
  if (!entry) return null
  if (entry.word === 'redrawn') return <RedrawnNotice entry={entry} revision={revision} />
  if (marks.length === 0) return null
  return (
    <PageMarks
      page={page}
      marks={marks}
      pins={pins}
      touch={touch}
      selected={changes.selected}
      select={changes.select}
      inert={inert}
    />
  )
}

function PageMarks({
  page,
  marks,
  pins,
  touch,
  selected,
  select,
  inert,
}: {
  page: number
  marks: readonly ChangeView[]
  pins: readonly MarkPin[]
  touch: boolean
  selected: ChangeView | null
  select: PlanChanges['select']
  inert: boolean
}): JSX.Element {
  const [ref, size] = useLayerSize()
  const wordy = size.width >= WORDS_FROM_PX
  const opened = selected?.page === page ? selected : null
  const pagePins = useMemo(() => pins.filter((pin) => pin.page === page), [pins, page])
  const layout = useSettledLabels({ marks, pins: pagePins, size, wordy, touch })
  const spots = layout?.spots ?? []
  const own = new Map(spots.filter((spot) => spot.ids.length === 1).map((spot) => [spot.ids[0], spot]))
  const folds = spots.filter((spot) => spot.ids.length > 1)
  return (
    <div ref={ref} className="absolute inset-0" data-testid="change-marks" data-page={page} data-inert={inert || undefined}>
      {opened && opened.inkBefore.length > 0 && <InkBefore change={opened} />}
      {marks.map((change) => (
        <MarkPatch
          key={change.id}
          change={change}
          patch={layout?.patches.get(change.id) ?? null}
          label={own.get(change.id) ?? null}
          opened={opened?.id === change.id}
          select={select}
          inert={inert}
        />
      ))}
      {folds.map((spot) => (
        <MarkFold
          key={spot.ids.join(':')}
          spot={spot}
          changes={marks.filter((change) => spot.ids.includes(change.id))}
          opened={opened !== null && spot.ids.includes(opened.id)}
          select={select}
          inert={inert}
        />
      ))}
    </div>
  )
}

/** Each label keeps the place it had when the page last came to rest while that place stays free, and new marks or pins lay the page out afresh: the sizes passed on the way and the order marks arrived in never move a label. */
function useSettledLabels({
  marks,
  pins,
  size,
  wordy,
  touch,
}: {
  marks: readonly ChangeView[]
  pins: readonly MarkPin[]
  size: Size
  wordy: boolean
  touch: boolean
}): LabelLayout | null {
  const [layout, setLayout] = useState<LabelLayout | null>(null)
  const settled = useRef<{ field: string; layout: LabelLayout } | null>(null)
  const { width, height } = size
  useLayoutEffect(() => {
    const field = `${touch}|${marks.map((change) => `${change.id}:${change.words}:${change.newerBox.x},${change.newerBox.y},${change.newerBox.w},${change.newerBox.h}`).join(';')}|${pins.map((pin) => `${pin.x},${pin.y}`).join(';')}`
    if (settled.current?.field !== field) settled.current = null
    const next = layOutChangeLabels({
      marks: marks.map((change) => ({ id: change.id, box: change.newerBox, words: change.words })),
      pins,
      size: { width, height },
      wordy,
      touch,
      previous: settled.current?.layout ?? null,
    })
    setLayout(next)
    if (width <= 0) return
    const rest = window.setTimeout(() => {
      settled.current = { field, layout: next }
    }, SETTLE_MS)
    return () => window.clearTimeout(rest)
  }, [marks, pins, width, height, wordy, touch])
  return layout
}

function useMarkWords(): (change: Pick<ChangeView, 'guard' | 'words'>) => string {
  const t = useTranslations(documentChangesCopy)
  return (change) => (change.guard === 'fire_rating' ? t('mark.fireRating', { words: change.words }) : change.words)
}

function MarkPatch({
  change,
  patch,
  label,
  opened,
  select,
  inert,
}: {
  change: ChangeView
  patch: PxBox | null
  label: LabelSpot | null
  opened: boolean
  select: PlanChanges['select']
  inert: boolean
}): JSX.Element {
  const t = useTranslations(documentChangesCopy)
  const words = useMarkWords()(change)
  const pressedAt = useRef<{ x: number; y: number } | null>(null)
  const dragged = (event: { clientX: number; clientY: number }): boolean => {
    const from = pressedAt.current
    pressedAt.current = null
    return from !== null && Math.hypot(event.clientX - from.x, event.clientY - from.y) > DRAG_PX
  }
  const wordy = label?.wordy ?? false
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          tabIndex={inert ? -1 : 0}
          aria-label={words}
          aria-current={opened}
          data-guard={change.guard ?? undefined}
          data-frame-through
          data-testid="change-mark"
          data-attr="document-change-mark"
          onPointerDown={(event: PointerEvent) => {
            pressedAt.current = { x: event.clientX, y: event.clientY }
          }}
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
            minWidth: PATCH_MIN_PX,
            minHeight: PATCH_MIN_PX,
          }}
        >
          {label && patch && (
            <span
              aria-hidden
              data-testid="change-mark-label"
              data-short={wordy ? undefined : ''}
              className={cn(
                'change-mark-label rounded-control absolute z-[25] text-[11px] leading-[18px] font-medium whitespace-nowrap',
                wordy ? 'px-1 text-left' : 'text-center'
              )}
              style={{ left: label.box.x - patch.x, top: label.box.y - patch.y, width: label.box.w, height: label.box.h }}
            >
              <span className="block truncate" data-testid="change-mark-label-text">
                {wordy ? t('mark.words', { words: change.words }) : t('mark.short')}
              </span>
            </span>
          )}
        </button>
      </TooltipTrigger>
      {!wordy && (
        <TooltipContent tone="paper" side="top" data-testid="change-mark-words">
          {words}
        </TooltipContent>
      )}
    </Tooltip>
  )
}

/** Changes too close to label apart: one „△“ that lists each in words, and a press on one opens it. */
function MarkFold({
  spot,
  changes,
  opened,
  select,
  inert,
}: {
  spot: LabelSpot
  changes: readonly ChangeView[]
  opened: boolean
  select: PlanChanges['select']
  inert: boolean
}): JSX.Element {
  const t = useTranslations(documentChangesCopy)
  const wordsOf = useMarkWords()
  const [open, setOpen] = useState(false)
  const fire = changes.some((change) => change.guard === 'fire_rating')
  const all = changes.map((change) => ({ id: change.id, words: wordsOf(change) }))
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <span
        className={cn('absolute z-[25]', inert ? 'pointer-events-none' : 'pointer-events-auto')}
        style={{ left: spot.box.x, top: spot.box.y, width: spot.box.w, height: spot.box.h }}
      >
        <Tooltip>
          <TooltipTrigger asChild>
            <PopoverTrigger asChild>
              <button
                type="button"
                tabIndex={inert ? -1 : 0}
                aria-label={t('mark.fold', { count: changes.length, words: all.map((one) => one.words).join('; ') })}
                aria-current={opened}
                data-guard={fire ? 'fire_rating' : undefined}
                data-frame-through
                data-testid="change-mark-fold"
                data-attr="document-change-mark-fold"
                className="change-mark-fold change-mark-label rounded-control focus-visible:ring-ring/60 touch-target relative size-full cursor-pointer text-center text-[11px] leading-[18px] font-medium outline-none focus-visible:ring-2"
              >
                {t('mark.short')}
                <span
                  aria-hidden
                  data-testid="change-mark-fold-count"
                  className="change-mark-fold-count absolute flex h-3.5 min-w-3.5 items-center justify-center rounded-full px-0.5 font-mono text-[9px] leading-none font-semibold tabular-nums"
                  style={{ top: -FOLD_COUNT_PX, right: -FOLD_COUNT_PX }}
                >
                  {`${changes.length}×`}
                </span>
              </button>
            </PopoverTrigger>
          </TooltipTrigger>
          {!open && (
            <TooltipContent tone="paper" side="top" data-testid="change-mark-fold-words">
              {all.map((one) => (
                <span key={one.id} className="block">
                  {t('mark.words', { words: one.words })}
                </span>
              ))}
            </TooltipContent>
          )}
        </Tooltip>
      </span>
      <PopoverContent align="start" className="w-64 p-1" data-testid="change-mark-fold-list">
        <ul>
          {changes.map((change) => (
            <li key={change.id}>
              <button
                type="button"
                onClick={() => {
                  setOpen(false)
                  select(change.id, 'mark')
                }}
                data-testid="change-mark-fold-item"
                data-attr="document-change-mark-fold-item"
                className="hover:bg-hover flex min-h-9 w-full items-baseline gap-2 rounded-[10px] px-2 py-1.5 text-left text-sm pointer-coarse:min-h-11"
              >
                <span aria-hidden className="text-muted-foreground shrink-0">
                  {t('mark.short')}
                </span>
                <span className="min-w-0 flex-1">{change.words}</span>
                {change.guard === 'fire_rating' && (
                  <span className="text-feedback-danger shrink-0 text-xs font-medium">{t('list.fireRating')}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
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
