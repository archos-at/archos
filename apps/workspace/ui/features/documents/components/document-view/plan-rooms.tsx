'use client'

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react'
import { MeasureLine } from '@/components/ui/measure-mark'
import { MEASURE_PROVISIONAL_SIGN, measureLabelClass } from '@/components/ui/measure-mark-recipe'
import { useTranslations } from '@/i18n'
import { documentRoomsCopy } from '@/i18n/namespaces/document-rooms'
import { countedArea } from '@/lib/document-rooms/room-facts'
import type { RoomPageView, RoomView } from '@/lib/document-rooms/wire'
import { cn } from '@/lib/utils'
import type { SheetTape } from '../../hooks/use-sheet-tape'
import { areaInDoubt, areaWhileMoving, roomAt, roomBox, roomTitle, withCorner, type Place } from '../../lib/plan-rooms'
import { at, onPage, placeCard, pointIn } from '../../lib/review-overlay-geometry'
import { roomChipAt } from '../../lib/room-chip'
import { buildSnapIndex, snapPoint, type SnapIndex } from '../../lib/sheet-snap'
import { RoomCard, useAreaText, useRoomWords, type CheckScale } from './room-card'
import type { PlanRooms } from './use-plan-rooms'

const CLICK_SLOP_PX = 6
const SNAP_RADIUS_PX = 12
const KEY_STEP_PX = 1
const KEY_STEP_FAR_PX = 10
const ROOM_CARD_WIDTH = 288
const ROOM_CARD_SPAN = ROOM_CARD_WIDTH + 16
const LOUPE_PX = 96
const LOUPE_ZOOM = 2
const LOUPE_LIFT_PX = 88
const LABEL_ABOVE_LOUPE_PX = -LOUPE_LIFT_PX - LOUPE_PX / 2 - 6

type Size = { width: number; height: number }
type RoomTape = Pick<SheetTape, 'load' | 'targetsOf'>

interface Drag {
  index: number
  revision: number
  points: [number, number][]
  at: Place
  touch: boolean
  pointerId: number | null
}

const shares = (points: readonly Place[]): string => points.map(([x, y]) => `${x},${y}`).join(' ')

function useLayerSize(layer: RefObject<HTMLDivElement | null>): Size {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 })
  useEffect(() => {
    const node = layer.current
    if (!node || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) =>
      setSize((current) =>
        current.width === entry.contentRect.width && current.height === entry.contentRect.height
          ? current
          : { width: entry.contentRect.width, height: entry.contentRect.height }
      )
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [layer])
  return size
}

/** Rest and click on the paper itself: a pin, a card or a handle lives in the overlay and answers for itself. */
function usePaperPointer(
  layer: RefObject<HTMLDivElement | null>,
  { active, rooms, onRest, onClick }: { active: boolean; rooms: readonly RoomView[]; onRest: (room: RoomView | null) => void; onClick: (room: RoomView | null) => void }
): void {
  const latest = useRef({ rooms, onRest, onClick })
  useEffect(() => {
    latest.current = { rooms, onRest, onClick }
  })
  useEffect(() => {
    const surface = layer.current
    const overlay = surface?.parentElement
    const sheet = overlay?.parentElement
    if (!active || !surface || !overlay || !sheet) return
    let pressed: { x: number; y: number } | null = null
    let frame: number | null = null
    const onPaper = (event: Event) => event.target instanceof Node && !overlay.contains(event.target)
    const hit = (event: PointerEvent | MouseEvent) => {
      const point = pointIn(surface, event)
      return point ? roomAt(latest.current.rooms, [point.x, point.y]) : null
    }
    const move = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || event.buttons !== 0) return
      if (frame !== null) cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        frame = null
        latest.current.onRest(onPaper(event) ? hit(event) : null)
      })
    }
    const leave = () => {
      if (frame !== null) cancelAnimationFrame(frame)
      frame = null
      latest.current.onRest(null)
    }
    const down = (event: PointerEvent) => {
      pressed = { x: event.clientX, y: event.clientY }
    }
    const click = (event: MouseEvent) => {
      const from = pressed
      pressed = null
      if (event.button !== 0 || !onPaper(event)) return
      if (from && Math.hypot(event.clientX - from.x, event.clientY - from.y) > CLICK_SLOP_PX) return
      latest.current.onClick(hit(event))
    }
    sheet.addEventListener('pointermove', move)
    sheet.addEventListener('pointerleave', leave)
    sheet.addEventListener('pointerdown', down)
    sheet.addEventListener('click', click)
    return () => {
      if (frame !== null) cancelAnimationFrame(frame)
      sheet.removeEventListener('pointermove', move)
      sheet.removeEventListener('pointerleave', leave)
      sheet.removeEventListener('pointerdown', down)
      sheet.removeEventListener('click', click)
      latest.current.onRest(null)
    }
  }, [active, layer])
}

function useSnapIndex(tape: RoomTape, page: number, wanted: boolean): SnapIndex | null {
  const { load, targetsOf } = tape
  useEffect(() => {
    if (wanted) load(page)
  }, [load, page, wanted])
  const targets = targetsOf(page)
  return useMemo(() => (targets ? buildSnapIndex(targets) : null), [targets])
}

export function PlanRoomsLayer({
  page,
  rooms,
  tape,
  active,
  cardBeside,
  checkScale = null,
}: {
  page: number
  rooms: PlanRooms
  tape: RoomTape
  active: boolean
  cardBeside: boolean
  checkScale?: CheckScale
}): JSX.Element | null {
  const layer = useRef<HTMLDivElement | null>(null)
  const size = useLayerSize(layer)
  const view = rooms.pageOf(page)
  const shown = view?.state === 'read' ? view.rooms : []
  const [rested, setRested] = useState<string | null>(null)
  const selected = rooms.selected?.page === page ? rooms.selected : null
  const { select } = rooms
  usePaperPointer(layer, {
    active: active && shown.length > 0,
    rooms: shown,
    onRest: (room) => setRested(room?.id ?? null),
    onClick: select,
  })
  const restedRoom = active ? (shown.find((room) => room.id === rested && room.id !== selected?.id) ?? null) : null
  return (
    <div ref={layer} className="pointer-events-none absolute inset-0" data-testid={`plan-rooms-${page}`}>
      {restedRoom && view && <RestedRoom room={restedRoom} page={view} index={shown.indexOf(restedRoom)} rooms={rooms} />}
      {selected && view && (
        <SelectedRoom
          key={selected.id}
          room={selected}
          page={view}
          index={shown.indexOf(selected)}
          rooms={rooms}
          tape={tape}
          size={size}
          layer={layer}
          cardBeside={cardBeside}
          checkScale={checkScale}
        />
      )}
    </div>
  )
}

function Outline({ points, testId }: { points: readonly Place[]; testId: string }): JSX.Element {
  return (
    <svg
      aria-hidden
      viewBox="0 0 1 1"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 z-20 size-full overflow-visible"
      data-testid={testId}
      data-points={shares(points)}
    >
      <MeasureLine points={points} closed surface="paper" />
    </svg>
  )
}

function RestedRoom({ room, page, index, rooms }: { room: RoomView; page: RoomPageView; index: number; rooms: PlanRooms }): JSX.Element {
  const t = useTranslations(documentRoomsCopy)
  const words = useRoomWords()
  const areaText = useAreaText()
  const area = countedArea(room, page)
  const name = roomTitle(room, index, words)
  const [x, y] = roomChipAt(room.points, room.labelAt, room.stamp.length)
  return (
    <>
      <Outline points={room.points} testId="plan-room-rested" />
      <span
        role="status"
        data-testid="plan-room-rest"
        className={cn(measureLabelClass('paper'), 'absolute z-30 max-w-56 -translate-x-1/2 truncate text-center leading-tight tabular-nums')}
        style={at(x, y)}
      >
        {area === null ? name : t('rest', { name, area: areaText(area, areaInDoubt(room, rooms.doubtOn(page.page))) })}
      </span>
    </>
  )
}

function SelectedRoom({
  room,
  page,
  index,
  rooms,
  tape,
  size,
  layer,
  cardBeside,
  checkScale,
}: {
  room: RoomView
  page: RoomPageView
  index: number
  rooms: PlanRooms
  tape: RoomTape
  size: Size
  layer: RefObject<HTMLDivElement | null>
  cardBeside: boolean
  checkScale: CheckScale
}): JSX.Element {
  const t = useTranslations(documentRoomsCopy)
  const words = useRoomWords()
  const areaText = useAreaText()
  const editable = rooms.canCorrect && room.points.length >= 3
  const saving = rooms.saving === room.id
  const snapIndex = useSnapIndex(tape, page.page, editable)
  const [drag, setDrag] = useState<Drag | null>(null)
  const points = drag?.points ?? room.points
  const name = roomTitle(room, index, words)

  const snapped = useCallback(
    (raw: Place): Place => (snapIndex && size.width > 0 ? (snapPoint(snapIndex, raw, size, SNAP_RADIUS_PX)?.at ?? raw) : raw),
    [snapIndex, size]
  )
  const begin = (corner: number, event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!editable || saving || event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    setDrag({
      index: corner,
      revision: room.revision,
      points: withCorner(room.points, corner, room.points[corner]),
      at: room.points[corner],
      touch: event.pointerType !== 'mouse',
      pointerId: event.pointerId,
    })
  }
  const follow = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!drag || drag.pointerId !== event.pointerId || event.buttons === 0 || !layer.current) return
    const point = pointIn(layer.current, event)
    if (!point) return
    const to = snapped([point.x, point.y])
    setDrag({ ...drag, points: withCorner(drag.points, drag.index, to), at: to })
  }
  const finish = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!drag || drag.pointerId !== event.pointerId) return
    const moved = drag.points.some(([x, y], corner) => x !== room.points[corner][0] || y !== room.points[corner][1])
    setDrag(null)
    if (event.type === 'pointerup' && moved) rooms.correct({ ...room, revision: drag.revision }, drag.points)
  }
  const nudge = (corner: number, event: ReactKeyboardEvent<HTMLButtonElement>) => {
    const steps: Record<string, Place> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
    const step = steps[event.key]
    if (drag && drag.pointerId !== null) return
    if (step && editable && !saving && size.width > 0) {
      event.preventDefault()
      event.stopPropagation()
      const px = event.shiftKey ? KEY_STEP_FAR_PX : KEY_STEP_PX
      const held = drag?.index === corner ? drag : { points: room.points, revision: room.revision }
      const from = held.points
      const to: Place = [onPage(from[corner][0] + (step[0] * px) / size.width), onPage(from[corner][1] + (step[1] * px) / size.height)]
      setDrag({ index: corner, revision: held.revision, points: withCorner(from, corner, to), at: to, touch: false, pointerId: null })
      return
    }
    if (!drag) return
    if (event.key === 'Enter') {
      event.preventDefault()
      event.stopPropagation()
      setDrag(null)
      rooms.correct({ ...room, revision: drag.revision }, drag.points)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setDrag(null)
    }
  }
  const liveArea = drag ? areaWhileMoving(room, drag.points) : null
  return (
    <>
      <Outline points={points} testId="plan-room-selected" />
      {editable &&
        points.map(([x, y], corner) => (
          <button
            key={corner}
            type="button"
            data-testid="plan-room-corner"
            data-attr="plan-room-corner"
            data-zoom-tap="off"
            aria-label={t('card.corner', { number: corner + 1, name })}
            aria-describedby={`plan-room-corner-hint-${room.id}`}
            onPointerDown={(event) => begin(corner, event)}
            onPointerMove={follow}
            onPointerUp={finish}
            onPointerCancel={finish}
            onKeyDown={(event) => nudge(corner, event)}
            onBlur={() => {
              if (drag?.pointerId === null) setDrag(null)
            }}
            className={cn(
              'group/corner pointer-events-auto absolute z-30 flex size-5 -translate-x-1/2 -translate-y-1/2 touch-none items-center justify-center rounded-full outline-none pointer-coarse:size-11',
              drag?.index === corner ? 'cursor-grabbing' : 'cursor-grab'
            )}
            style={at(x, y)}
          >
            <span
              aria-hidden
              className="bg-paper-ink-foreground ring-paper-ink group-focus-visible/corner:ring-ring size-2.5 rounded-[2px] ring-[1.5px] group-focus-visible/corner:ring-2 pointer-coarse:size-3.5"
            />
          </button>
        ))}
      {editable && (
        <span id={`plan-room-corner-hint-${room.id}`} className="sr-only">
          {t('card.cornerHint')}
        </span>
      )}
      {drag?.touch && <RoomLoupe layer={layer} at={drag.at} size={size} />}
      {drag && liveArea !== null && (
        <span
          role="status"
          data-testid="plan-room-live-area"
          className={cn(
            measureLabelClass('paper', true),
            'absolute z-40 -translate-x-1/2 tabular-nums',
            drag.touch && '-translate-y-full'
          )}
          style={{ ...at(drag.at[0], drag.at[1]), marginTop: drag.touch ? LABEL_ABOVE_LOUPE_PX : 14 }}
        >
          {`${MEASURE_PROVISIONAL_SIGN} ${areaText(liveArea, false)}`}
        </span>
      )}
      {cardBeside && !drag && (
        <RoomCardBeside room={room} page={page} index={index} rooms={rooms} size={size} checkScale={checkScale} />
      )}
    </>
  )
}

function RoomLoupe({ layer, at: point, size }: { layer: RefObject<HTMLDivElement | null>; at: Place; size: Size }): JSX.Element {
  const loupe = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    const target = loupe.current
    const source = layer.current?.parentElement?.parentElement?.querySelector('canvas')
    const context = target?.getContext('2d')
    if (!target || !source || !context || size.width <= 0) return
    const ratio = window.devicePixelRatio || 1
    target.width = LOUPE_PX * ratio
    target.height = LOUPE_PX * ratio
    const scale = source.width / size.width
    const span = (LOUPE_PX / LOUPE_ZOOM) * scale
    const sx = point[0] * size.width * scale - span / 2
    const sy = point[1] * size.height * scale - span / 2
    context.clearRect(0, 0, target.width, target.height)
    context.drawImage(source, sx, sy, span, span, 0, 0, target.width, target.height)
  }, [layer, point, size])
  return (
    <span
      aria-hidden
      data-testid="plan-room-loupe"
      className="bg-sheet pointer-events-none absolute z-40 -translate-x-1/2 overflow-hidden rounded-full shadow-md"
      style={{ ...at(point[0], point[1]), width: LOUPE_PX, height: LOUPE_PX, marginTop: -LOUPE_LIFT_PX - LOUPE_PX / 2 }}
    >
      <canvas ref={loupe} className="size-full" />
      <span className="bg-paper-ink absolute top-1/2 left-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full" />
    </span>
  )
}

function cardStyle(room: RoomView, size: Size): CSSProperties {
  const anchor = placeCard(roomBox(room), size, ROOM_CARD_SPAN)
  const place = at(anchor.x, anchor.y)
  if (anchor.placement === 'right') return { ...place, marginLeft: 12 }
  if (anchor.placement === 'left') return { ...place, marginLeft: -12, transform: 'translateX(-100%)' }
  return { ...place, marginTop: 12 }
}

function RoomCardBeside({
  room,
  page,
  index,
  rooms,
  size,
  checkScale,
}: {
  room: RoomView
  page: RoomPageView
  index: number
  rooms: PlanRooms
  size: Size
  checkScale: CheckScale
}): JSX.Element {
  return (
    <div
      data-testid="plan-room-card"
      data-zoom-tap="off"
      className="bg-popover text-popover-foreground rounded-overlay pointer-events-auto absolute z-40 shadow-md"
      style={{ ...cardStyle(room, size), width: ROOM_CARD_WIDTH }}
    >
      <RoomCard room={room} page={page} index={index} rooms={rooms} checkScale={checkScale} />
    </div>
  )
}

export function PlanRoomSheet({ rooms, checkScale = null }: { rooms: PlanRooms; checkScale?: CheckScale }): JSX.Element | null {
  const room = rooms.selected
  const page = room ? rooms.pageOf(room.page) : null
  if (!room || !page) return null
  return (
    <div
      data-testid="plan-room-sheet"
      data-zoom-tap="off"
      tabIndex={0}
      className="bg-card border-base rounded-t-overlay animate-in slide-in-from-bottom-4 fade-in-0 duration-base ease-entrance absolute inset-x-0 bottom-0 z-30 max-h-[60%] overflow-y-auto overscroll-contain border-t pb-[env(safe-area-inset-bottom)] shadow-lg motion-reduce:animate-none"
    >
      <span aria-hidden className="bg-border mx-auto mt-2 block h-1 w-9 rounded-full" />
      <RoomCard room={room} page={page} index={page.rooms.indexOf(room)} rooms={rooms} checkScale={checkScale} />
    </div>
  )
}
