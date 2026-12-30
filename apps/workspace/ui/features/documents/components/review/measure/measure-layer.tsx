'use client'

import { useRef, type JSX, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { Copy, X } from 'lucide-react'
import { toast } from 'sonner'
import { ReceiptGlyph } from '@/components/motion/swap'
import { MeasureEnd, MeasureLabel, MeasureLine } from '@/components/ui/measure-mark'
import {
  labelAnchor,
  MEASURE_LABEL_AT_CLASS,
  MEASURE_PROVISIONAL_SIGN,
  roomLabelAnchor,
  measureLabelClass,
  type MeasureMarkPoint,
} from '@/components/ui/measure-mark-recipe'
import { useModifierLabel } from '@/components/shell/shortcut-keys'
import { useLocale, useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { filesCopy } from '@/i18n/namespaces/files'
import { useTransientFlag } from '@/hooks/use-transient-flag'
import { isKeptMeasure, type PagePoint } from '@/lib/annotations/measure-shapes'
import { isLive, type AnnotationView } from '@/lib/annotations/types'
import { cn } from '@/lib/utils'
import type { DocumentReview } from '../../../hooks/use-document-review'
import type { PageSize } from '../../../hooks/use-sheet-tape'
import { px, share } from '../../../lib/sheet-pointing'
import { focusPages } from '../../../lib/step-key'
import { DetectedRoomsLayer } from './detected-rooms-layer'
import { formatOnSheet, formatProvisional, formatRounded } from '../../../lib/tape-format'
import { spreadLabels } from './label-spread'
import { measuredNote, measuredValue } from './measured-note'

export type MeasureLayerReview = Pick<
  DocumentReview,
  'annotations' | 'selectedId' | 'select' | 'tape' | 'setDraft' | 'canAnnotate'
> &
  Partial<Pick<DocumentReview, 'rooms'>>

const override = (event: { ctrlKey: boolean; metaKey: boolean }): boolean =>
  event.ctrlKey || event.metaKey

const LABEL_GAP_PX = 8
const DRAG_PX = 6
const END_GAP_PX = 14
const ROOM_AT_RIGHT_PX = 160
const SHORTEST_LABELLED_LEG_PX = 56

interface Press {
  from: PagePoint
  x: number
  y: number
  stretching: boolean
}

interface LabelPlace {
  at: MeasureMarkPoint
  className?: string
}

function labelPlace(points: readonly MeasureMarkPoint[], closed: boolean): LabelPlace {
  const at = labelAnchor(points, closed)
  if (closed || points.length < 2) return { at }
  const [x0, y0] = points[0]
  const [x1, y1] = points[points.length - 1]
  return Math.abs(x1 - x0) >= Math.abs(y1 - y0)
    ? { at: [at[0], at[1] - LABEL_GAP_PX], className: '-translate-y-full' }
    : { at: [at[0] + LABEL_GAP_PX, at[1]], className: 'translate-x-0' }
}

function endPlace([x, y]: MeasureMarkPoint, width: number): LabelPlace {
  return x + END_GAP_PX + ROOM_AT_RIGHT_PX <= width
    ? { at: [x + END_GAP_PX, y - END_GAP_PX], className: 'translate-x-0 -translate-y-full' }
    : { at: [x - END_GAP_PX, y - END_GAP_PX], className: '-translate-x-full -translate-y-full' }
}

function keptValue(
  annotation: AnnotationView,
  t: ReturnType<typeof useTranslations>,
  locale: string
): string | null {
  const rounded = annotation.reading ? formatRounded(annotation.reading, locale) : null
  const body = annotation.body.trim()
  const named =
    body &&
    !(['line', 'path', 'polygon'] as const).some(
      (shape) => t(`review.measure.shape.${shape}`) === body
    )
      ? body
      : null
  return rounded && named
    ? `${named.length > 28 ? `${named.slice(0, 27)}…` : named} · ${rounded}`
    : rounded
}

function KeptMeasure({
  annotation,
  size,
  value,
  at: [x, y],
  selected,
  onSelect,
  passThrough,
}: {
  annotation: AnnotationView
  size: PageSize
  value: string | null
  at: readonly [number, number]
  selected: boolean
  onSelect: () => void
  passThrough: boolean
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const points = px(annotation.points ?? [], size)
  const closed = annotation.shape === 'polygon'
  return (
    <>
      <svg
        aria-hidden
        className="pointer-events-none absolute inset-0 z-20 size-full overflow-visible"
      >
        <MeasureLine
          points={points}
          closed={closed}
          surface="paper"
          data-selected={selected || undefined}
        />
        {(annotation.shape === 'line' ? [points[0], points[points.length - 1]] : points).map(
          (at, index) => (
            <MeasureEnd key={index} at={at} kind="vertex" surface="paper" />
          )
        )}
      </svg>
      {value && (
        <button
          type="button"
          data-testid={`measure-kept-${annotation.id}`}
          aria-pressed={selected}
          aria-label={t('review.measure.kept', { number: annotation.number, value: value ?? '' })}
          onClick={onSelect}
          className={cn(
            MEASURE_LABEL_AT_CLASS,
            measureLabelClass('paper'),
            'focus-visible:ring-ring/60 z-30 focus-visible:ring-2',
            "pointer-coarse:after:absolute pointer-coarse:after:-inset-x-1 pointer-coarse:after:-inset-y-3.5 pointer-coarse:after:content-['']",
            passThrough ? 'pointer-events-none' : 'pointer-events-auto',
            selected && 'bg-paper-ink text-paper-ink-foreground'
          )}
          style={{ left: x, top: y }}
        >
          {value}
        </button>
      )}
    </>
  )
}

const CHIP_PART =
  'border-paper-ink-foreground/25 text-paper-ink-foreground/80 hover:text-paper-ink-foreground focus-visible:text-paper-ink-foreground underline-offset-2 hover:underline focus-visible:underline border-l px-2 py-1 pointer-coarse:min-h-11 pointer-coarse:px-3'

const alone = (act: () => void) => (event: ReactMouseEvent) => {
  event.stopPropagation()
  act()
}

function MeasuredChip({
  place: {
    at: [x, y],
    className,
  },
  value,
  onNote,
  onDiscard,
}: {
  place: LabelPlace
  value: string
  onNote: (() => void) | null
  onDiscard: () => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const tCommon = useTranslations(commonCopy)
  const [copied, raiseCopied] = useTransientFlag()
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(value)
      raiseCopied()
    } catch {
      toast.error(tCommon('copyableValue.failed'))
    }
  }
  return (
    <div
      role="group"
      aria-label={t('review.measure.measured', { value })}
      data-testid="measure-value"
      className={cn(
        MEASURE_LABEL_AT_CLASS,
        'bg-paper-ink text-paper-ink-foreground rounded-control pointer-events-auto z-30 flex items-stretch overflow-hidden text-xs shadow-md',
        className
      )}
      style={{ left: x, top: y }}
    >
      <span className="px-2 py-1 font-semibold whitespace-nowrap tabular-nums pointer-coarse:flex pointer-coarse:items-center">{value}</span>
      <button
        type="button"
        aria-label={copied ? tCommon('copyableValue.copied') : tCommon('copyableValue.copy', { value })}
        data-attr="measure-copy"
        data-testid="measure-copy"
        className={CHIP_PART}
        onClick={alone(() => void copy())}
      >
        <ReceiptGlyph done={copied} checkClassName="size-3.5">
          <Copy className="size-3.5" aria-hidden />
        </ReceiptGlyph>
      </button>
      {onNote && (
        <button
          type="button"
          data-attr="measure-as-note"
          data-testid="measure-as-note"
          className={cn(CHIP_PART, 'whitespace-nowrap')}
          onClick={alone(onNote)}
        >
          {t('review.measure.asNote')}
        </button>
      )}
      <button
        type="button"
        aria-label={t('review.measure.discardMeasured')}
        data-attr="measure-discard"
        data-testid="measure-discard"
        className={CHIP_PART}
        onClick={alone(onDiscard)}
      >
        <X className="size-3.5" aria-hidden />
      </button>
    </div>
  )
}

export function MeasureLayer({
  review,
  page,
  focused,
  size,
  blocked = false,
}: {
  review: MeasureLayerReview
  page: number
  focused: boolean
  size: PageSize
  blocked?: boolean
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const mod = useModifierLabel()
  const { locale } = useLocale()
  const press = useRef<Press | null>(null)
  const stretched = useRef(false)
  const { annotations, selectedId, select, tape } = review
  const kept = annotations.filter(
    (annotation) =>
      annotation.page === page &&
      annotation.onCurrentRevision &&
      isKeptMeasure(annotation) &&
      (isLive(annotation) || annotation.id === selectedId)
  )
  const active = focused && tape.active
  if ((!active && kept.length === 0) || size.width <= 0) return null
  const here = active && tape.page === page
  const hover = active && tape.hover?.page === page ? tape.hover : null
  const placing = tape.phase === 'placing'
  const shape = here ? px(tape.points, size) : []
  const closed = tape.closed
  const guide = hover && placing && shape.length > 0 ? [shape[shape.length - 1], px([hover.at], size)[0]] : null
  const rooms = active && review.rooms?.page === page ? review.rooms : null
  const lead = shape.length === 1 && guide ? guide : shape
  const closing = hover !== null && placing && Boolean(hover.closing)
  const end = guide && !closing ? guide[1] : shape[shape.length - 1]
  const place =
    placing && !closed && !closing && lead.length >= 2 && end
      ? endPlace(end, size.width)
      : closing
        ? { at: labelAnchor(shape, true) }
        : labelPlace(lead, closed)
  const [lx, ly] = place.at
  const sheetValue =
    here && tape.onSheet && tape.provisional
      ? t('review.measure.onSheet', { value: formatOnSheet(tape.provisional.value, tape.provisional.unit, locale) })
      : null
  const engineValue = here ? measuredValue(tape, t, locale) : null
  const provisional =
    here && !engineValue && tape.provisional
      ? (sheetValue ?? formatProvisional(tape.provisional.value, tape.provisional.unit, locale))
      : null
  const shownValue = engineValue ?? provisional
  const labelled = shownValue && tape.doubtful ? `${MEASURE_PROVISIONAL_SIGN} ${shownValue}` : shownValue
  const finishing = here && placing && tape.canFinish

  const unscaled = tape.unscaled(page) && tape.mode === 'room'
  const keptLabels = spreadLabels(
    labelled && lead.length >= 2
      ? [{ x: lx, y: ly, text: engineValue ? `${labelled} ⧉ ${t('review.measure.asNote')} ×` : labelled }]
      : [],
    kept.map((annotation) => {
      const points = px(annotation.points ?? [], size)
      const [x, y] = annotation.shape === 'polygon' ? roomLabelAnchor(points) : labelAnchor(points)
      return { x, y, text: keptValue(annotation, t, locale) ?? '' }
    }),
    size.width
  )
  const onDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    focusPages(event.currentTarget)
    const at = share(event.currentTarget, event)
    const fresh = tape.points.length === 0 || tape.phase !== 'placing'
    press.current =
      at && event.button === 0 && event.pointerType !== 'touch' && tape.mode === 'drawn' && fresh
        ? { from: at, x: event.clientX, y: event.clientY, stretching: false }
        : null
  }
  const onMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const held = press.current
    const at = share(event.currentTarget, event)
    if (held && at && (event.buttons & 1) === 1) {
      if (!held.stretching && Math.hypot(event.clientX - held.x, event.clientY - held.y) > DRAG_PX) {
        held.stretching = true
        event.currentTarget.setPointerCapture?.(event.pointerId)
      }
      if (held.stretching) {
        select(null)
        tape.stretch(page, held.from, at, size, override(event), false)
        return
      }
    }
    tape.pointer(page, at, size, override(event))
  }
  const onUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const held = press.current
    press.current = null
    const at = share(event.currentTarget, event)
    if (!held?.stretching || !at) return
    stretched.current = true
    tape.stretch(page, held.from, at, size, override(event), true)
  }
  return (
    <div className="pointer-events-none absolute inset-0" data-testid={`measure-layer-${page}`}>
      {active && !blocked && (
        <div
          aria-hidden
          data-testid={`measure-capture-${page}`}
          data-zoom-tap="off"
          className={cn(
            'pointer-events-auto absolute inset-0 z-10',
            unscaled ? 'cursor-not-allowed' : 'cursor-crosshair'
          )}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerLeave={() => tape.pointer(page, null, size)}
          onClick={(event) => {
            if (stretched.current) {
              stretched.current = false
              return
            }
            const at = share(event.currentTarget, event)
            if (!at) return
            select(null)
            tape.add(page, at, size, override(event))
          }}
          onDoubleClick={() => tape.finish()}
        />
      )}
      {kept.map((annotation, index) => (
        <KeptMeasure
          key={annotation.id}
          annotation={annotation}
          size={size}
          value={keptLabels[index].text || null}
          at={[keptLabels[index].x, keptLabels[index].y]}
          selected={annotation.id === selectedId}
          onSelect={() => select(annotation.id === selectedId ? null : annotation.id)}
          passThrough={active && !blocked && tape.points.length > 0}
        />
      ))}
      {rooms?.found && (
        <DetectedRoomsLayer found={rooms.found} size={size} selected={rooms.selected} onSelect={rooms.select} />
      )}
      {(here || hover) && tape.mode !== 'count' && (
        <svg
          aria-hidden
          className="pointer-events-none absolute inset-0 z-20 size-full overflow-visible"
          data-testid="measure-in-hand"
        >
          <MeasureLine points={shape} closed={closed} placing={placing} surface="paper" data-testid="measure-shape" />
          {guide && <MeasureLine points={guide} placing surface="paper" data-testid="measure-guide" />}
          {here &&
            px(tape.points, size).map((at, index) => (
              <MeasureEnd
                key={index}
                at={at}
                kind={tape.kinds[index] ?? 'free'}
                surface="paper"
                data-testid="measure-point"
              />
            ))}
          {hover && placing && (
            <MeasureEnd
              at={px([hover.at], size)[0]}
              kind={hover.kind}
              surface="paper"
              data-testid="measure-hover"
            />
          )}
        </svg>
      )}
      {here && tape.mode === 'drawn' && tape.legs && !engineValue && (
        <div aria-hidden className="pointer-events-none absolute inset-0 z-20" data-testid="measure-legs">
          {tape.legs.map((leg, index) => {
            const [ax, ay] = shape[index]
            const [bx, by] = shape[(index + 1) % shape.length]
            if (Math.hypot(bx - ax, by - ay) < SHORTEST_LABELLED_LEG_PX) return null
            return (
              <span
                key={index}
                data-testid="measure-leg"
                className={cn(
                  MEASURE_LABEL_AT_CLASS,
                  measureLabelClass('paper'),
                  'text-meta px-1 py-0 font-normal opacity-85 tabular-nums'
                )}
                style={{ left: (ax + bx) / 2, top: (ay + by) / 2 }}
              >
                {tape.onSheet ? formatOnSheet(leg, 'm', locale) : formatProvisional(leg, 'm', locale)}
              </span>
            )
          })}
        </div>
      )}
      {hover && placing && (closing || hover.kind !== 'free') && (
        <span
          aria-hidden
          data-testid="measure-snap-tag"
          className={cn(
            measureLabelClass('paper'),
            'text-meta pointer-events-none absolute z-30 px-1.5 py-0'
          )}
          style={{ left: hover.at[0] * size.width + END_GAP_PX, top: hover.at[1] * size.height + END_GAP_PX }}
        >
          {closing ? t('review.measure.closeArea') : t(`review.measure.snapped.${hover.kind === 'free' ? 'vertex' : hover.kind}`, { key: mod })}
        </span>
      )}
      {engineValue && labelled && shape.length >= 2 && (
        <MeasuredChip
          place={place}
          value={labelled}
          onNote={
            review.canAnnotate
              ? () => {
                  review.setDraft(measuredNote(tape, size, engineValue))
                  tape.clear()
                }
              : null
          }
          onDiscard={tape.clear}
        />
      )}
      {provisional && labelled && lead.length >= 2 && (
        <MeasureLabel
          x={lx}
          y={ly}
          surface="paper"
          provisional={tape.doubtful}
          className={cn('z-30', place.className, finishing && 'pointer-coarse:pointer-events-auto pointer-coarse:flex pointer-coarse:items-center pointer-coarse:gap-2')}
          data-testid="measure-provisional"
          aria-label={t('review.measure.provisionalLabel', { value: labelled })}
        >
          {provisional}
          {finishing && (
            <button
              type="button"
              data-attr="measure-finish-touch"
              data-testid="measure-finish-touch"
              className="pointer-fine:hidden min-h-11 font-semibold underline-offset-2 hover:underline"
              onClick={alone(tape.finish)}
            >
              {t('review.measure.finish')}
            </button>
          )}
          {finishing && tape.canClose && (
            <button
              type="button"
              data-attr="measure-close-touch"
              data-testid="measure-close-touch"
              className="pointer-fine:hidden min-h-11 font-semibold underline-offset-2 hover:underline"
              onClick={alone(tape.close)}
            >
              {t('review.measure.closeArea')}
            </button>
          )}
        </MeasureLabel>
      )}
    </div>
  )
}
