'use client'

import { useEffect, useRef, useState, type JSX, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { MeasureEnd, MeasureLabel, MeasureLine } from '@/components/ui/measure-mark'
import { labelAnchor } from '@/components/ui/measure-mark-recipe'
import type { PagePoint } from '@/lib/annotations/measure-shapes'
import type { TapeRooms } from '@/lib/drawing-tape/wire'
import { cn } from '@/lib/utils'
import { boxFrom, type CountHit, type PageSize, type ShareBox, type Trace } from '../../../lib/sheet-pointing'
import { DetectedRoomsLayer } from '../measure/detected-rooms-layer'

const SLOP_PX = 5
const HOLD_MS = 380
const PAD_PX = 3

export interface SheetPointerHandlers {
  onClick: (page: number, at: PagePoint, size: PageSize) => void
  onDrag: (page: number, from: PagePoint, to: PagePoint, size: PageSize) => void
  onScope: (page: number, box: ShareBox) => void
  onSelectRoom: (page: number, index: number) => void
}

export interface SheetPointerView {
  rooms: TapeRooms | null
  showRooms: boolean
  selectedRoom: number | null
  hits: ReadonlyArray<CountHit & { index: number }>
  scope: ShareBox | null
  picking: boolean
  trace: Trace | null
  value: string | null
  differences: ReadonlyArray<{ number: number; box: ShareBox; active: boolean }>
}

const share = (element: HTMLElement, event: { clientX: number; clientY: number }): PagePoint | null => {
  const rect = element.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null
  const clamp = (value: number) => Math.min(1, Math.max(0, value))
  return [clamp((event.clientX - rect.left) / rect.width), clamp((event.clientY - rect.top) / rect.height)]
}

const px = (points: readonly PagePoint[], size: PageSize) => points.map(([x, y]) => [x * size.width, y * size.height] as const)

const boxOutline = ([x, y, w, h]: ShareBox, size: PageSize, pad = PAD_PX) => {
  const left = x * size.width - pad
  const top = y * size.height - pad
  const right = (x + w) * size.width + pad
  const bottom = (y + h) * size.height + pad
  return [
    [left, top],
    [right, top],
    [right, bottom],
    [left, bottom],
  ] as const
}

export function SheetPointer({
  page,
  view,
  on,
  card = null,
}: {
  page: number
  view: SheetPointerView
  on: SheetPointerHandlers
  card?: { at: PagePoint; node: ReactNode } | null
}): JSX.Element {
  const root = useRef<HTMLDivElement | null>(null)
  const [size, setSize] = useState<PageSize>({ width: 0, height: 0 })
  const press = useRef<{ id: number; touch: boolean; start: PagePoint; client: [number, number]; dragging: boolean; armed: boolean; timer: number | null } | null>(null)
  const [live, setLive] = useState<{ from: PagePoint; to: PagePoint } | null>(null)

  useEffect(() => {
    const element = root.current
    if (!element) return
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    const hold = (event: TouchEvent) => {
      if (press.current?.armed) event.preventDefault()
    }
    element.addEventListener('touchmove', hold, { passive: false })
    return () => {
      observer.disconnect()
      element.removeEventListener('touchmove', hold)
    }
  }, [])

  const release = () => {
    if (press.current?.timer) window.clearTimeout(press.current.timer)
    press.current = null
    setLive(null)
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    const at = share(event.currentTarget, event)
    if (!at) return
    const touch = event.pointerType === 'touch'
    const timer = touch
      ? window.setTimeout(() => {
          if (press.current && !press.current.dragging) press.current.armed = true
        }, HOLD_MS)
      : null
    press.current = { id: event.pointerId, touch, start: at, client: [event.clientX, event.clientY], dragging: false, armed: !touch, timer }
  }
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = press.current
    if (!current || current.id !== event.pointerId) return
    const moved = Math.hypot(event.clientX - current.client[0], event.clientY - current.client[1])
    if (!current.dragging && moved > SLOP_PX) {
      if (!current.armed) {
        release()
        return
      }
      current.dragging = true
      event.currentTarget.setPointerCapture?.(event.pointerId)
    }
    if (!current.dragging) return
    const at = share(event.currentTarget, event)
    if (at) setLive({ from: current.start, to: at })
  }
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = press.current
    if (!current || current.id !== event.pointerId) return
    const at = share(event.currentTarget, event) ?? current.start
    const dragged = current.dragging
    release()
    if (!dragged) on.onClick(page, at, size)
    else if (view.picking) on.onScope(page, boxFrom(current.start, at))
    else on.onDrag(page, current.start, at, size)
  }

  const traced = view.trace && view.trace.page === page ? view.trace : null
  const tracePoints = traced ? px(traced.points, size) : []
  const liveBox = live && view.picking ? boxFrom(live.from, live.to) : null
  const liveLine = live && !view.picking ? px([live.from, live.to], size) : null
  const [lx, ly] = tracePoints.length >= 2 ? labelAnchor(tracePoints, Boolean(traced?.closed)) : [0, 0]
  const selected = view.rooms && view.selectedRoom !== null ? view.rooms.rooms[view.selectedRoom] : null

  return (
    <div ref={root} className="absolute inset-0" data-testid={`sheet-pointer-${page}`}>
      <div
        aria-hidden
        data-zoom-tap="off"
        data-picking={view.picking || undefined}
        className={cn('pointer-events-auto absolute inset-0 touch-pan-x touch-pan-y select-none', view.picking ? 'cursor-crosshair' : 'cursor-default')}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={release}
      />
      {view.rooms && view.showRooms && size.width > 0 && (
        <DetectedRoomsLayer found={view.rooms} size={size} selected={view.selectedRoom} onSelect={(index) => on.onSelectRoom(page, index)} />
      )}
      <svg aria-hidden className="pointer-events-none absolute inset-0 z-20 size-full overflow-visible" data-testid={`sheet-marks-${page}`}>
        {selected && !view.showRooms && <MeasureLine points={px(selected.points, size)} closed surface="paper" data-testid="sheet-room-outline" />}
        {view.hits.map((hit) =>
          hit.sure ? (
            <MeasureLine key={hit.index} points={boxOutline(hit.box, size)} closed surface="paper" data-testid="sheet-count-hit" />
          ) : (
            <rect
              key={hit.index}
              data-testid="sheet-count-hit-unsure"
              className="text-warning"
              x={hit.box[0] * size.width - PAD_PX - 2}
              y={hit.box[1] * size.height - PAD_PX - 2}
              width={hit.box[2] * size.width + 2 * PAD_PX + 4}
              height={hit.box[3] * size.height + 2 * PAD_PX + 4}
              rx={2}
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeDasharray="4 3"
              vectorEffect="non-scaling-stroke"
            />
          )
        )}
        {(view.scope || liveBox) && (
          <MeasureLine points={boxOutline((liveBox ?? view.scope) as ShareBox, size, 0)} closed placing surface="paper" data-testid="sheet-count-scope" />
        )}
        {traced && <MeasureLine points={tracePoints} closed={traced.closed} surface="paper" data-testid="sheet-trace" />}
        {traced && !traced.closed && tracePoints.map((at, index) => <MeasureEnd key={index} at={at} kind={index === 0 ? 'vertex' : 'free'} surface="paper" />)}
        {liveLine && <MeasureLine points={liveLine} placing surface="paper" data-testid="sheet-trace-live" />}
      </svg>
      {view.differences.map(({ number, box, active }) => (
        <span
          key={number}
          aria-hidden
          data-testid="sheet-difference"
          className={cn(
            'border-paper-ink pointer-events-none absolute z-20 rounded-[2px] border-2 border-dashed',
            active && 'border-solid'
          )}
          style={{ left: box[0] * size.width - 4, top: box[1] * size.height - 4, width: box[2] * size.width + 8, height: box[3] * size.height + 8 }}
        >
          <span className="bg-paper-ink text-paper-ink-foreground text-meta absolute -top-2.5 -left-2.5 flex size-5 items-center justify-center rounded-full font-medium tabular-nums">
            {number}
          </span>
        </span>
      ))}
      {traced && view.value && (
        <MeasureLabel x={lx} y={ly} surface="paper" className="z-30" data-testid="sheet-trace-value">
          {view.value}
        </MeasureLabel>
      )}
      {card && card.node && (
        <div
          className="pointer-events-auto absolute z-40"
          data-testid="sheet-card-anchor"
          style={{
            left: card.at[0] * size.width + (card.at[0] > 0.55 ? -16 : 16),
            top: card.at[1] * size.height + (card.at[1] > 0.6 ? -16 : 16),
            transform: `translate(${card.at[0] > 0.55 ? '-100%' : '0'}, ${card.at[1] > 0.6 ? '-100%' : '0'})`,
          }}
        >
          {card.node}
        </div>
      )}
    </div>
  )
}
