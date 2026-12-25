'use client'

import type { JSX, MouseEvent } from 'react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { scrollTravel } from '@/components/motion/reduced-motion'
import { cn } from '@/lib/utils'
import { placeDots, roomFor, seen, spotOf, spotWithin, widthFor, type MarkPlacement, type PixelBox, type SheetInk, type SheetSize, type SheetView } from './dot-places'
import { FRAME_WIDTH, placeFrame } from './place-frame'
import { PlaceMarker } from './place-marker'
import { useSettled } from './use-settled'

export interface PlaceMark {
  key: string
  sign: number | string
  words?: string
  name: string
  box: { x: number; y: number; w: number; h: number }
  quiet?: boolean
  active: boolean
  outlined?: boolean
  pressed?: boolean
  toldElsewhere?: boolean
  /** Drawn only once it is looked at, by something that rings the place already: it opens as it arrives and brings no frame. */
  arrives?: 'at-once' | 'after-the-glide'
  preview?: (on: boolean) => void
  press?: (event: MouseEvent) => void
  data?: Record<`data-${string}`, string | number>
}

export interface PlaceMarksProps {
  marks: readonly PlaceMark[]
  size: SheetSize
  ink: SheetInk
  ready?: boolean
  view?: SheetView | null
  repeated?: boolean
}

const FOCUSED_DOT =
  'focus-visible:[&_[data-slot=place-marker-dot]]:outline-2 focus-visible:[&_[data-slot=place-marker-dot]]:outline-offset-2 focus-visible:[&_[data-slot=place-marker-dot]]:outline-ring'

const share = (value: number): number => (Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : 0)

const boxOn = ({ x, y, w, h }: PlaceMark['box'], { width, height }: SheetSize): PixelBox => ({
  left: share(x) * width,
  top: share(y) * height,
  width: Math.min(share(w), 1 - share(x)) * width,
  height: Math.min(share(h), 1 - share(y)) * height,
})

const WHOLE: SheetSize = { width: 100, height: 100 }
const NO_WIDTHS: ReadonlyMap<string, number> = new Map()
const NO_DOTS: readonly MarkPlacement[] = []

/** True once what stood when `there` came has been painted, so a dot never travels from where it was not seen. */
function usePainted(there: boolean): boolean {
  const [painted, setPainted] = useState(false)
  useEffect(() => {
    if (!there) return
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setPainted(true))
    })
    return () => cancelAnimationFrame(frame)
  }, [there])
  return painted
}

/** Each place shows its dot. Its words and its frame appear only while someone looks at it, so the drawing stays readable. */
export function PlaceMarks({ marks, size, ink, ready = true, view = null, repeated = false }: PlaceMarksProps): JSX.Element {
  const [widths, setWidths] = useState(NO_WIDTHS)
  const measured = useCallback((words: string, width: number) => {
    setWidths((known) => (known.get(words) === width ? known : new Map(known).set(words, width)))
  }, [])
  const shape = JSON.stringify(marks.map(({ key, box: { x, y, w, h }, words }) => [key, x, y, w, h, words ?? '']))
  const stood = useRef({ shape: '', last: NO_DOTS, dots: new Map<number, readonly MarkPlacement[]>() })
  const laid = useSettled(useMemo(() => ({ view, width: size.width }), [view, size.width]))
  const { width } = laid
  const height = width * (size.height / size.width)
  const settledView = width === size.width ? laid.view : null
  const dots = useMemo(() => {
    const sheet = { width, height }
    const places = JSON.parse(shape) as Array<[string, number, number, number, number, string]>
    return placeDots(
      places.map(([, x, y, w, h]) => boxOn({ x, y, w, h }, sheet)),
      sheet,
      (at, half) => ink(at, half, width),
      places.map(([, , , , , words]) => widths.get(words) ?? 0),
      stood.current.shape === shape ? (stood.current.dots.get(Math.round(width)) ?? stood.current.last) : NO_DOTS,
      settledView,
    )
  }, [shape, width, height, ink, widths, settledView])
  const laidOut = ready && marks.every(({ words }) => !words || widths.has(words))
  useLayoutEffect(() => {
    if (!laidOut) return
    if (stood.current.shape !== shape) stood.current = { shape, last: NO_DOTS, dots: new Map() }
    stood.current.last = dots
    stood.current.dots.set(Math.round(width), dots)
  }, [shape, dots, width, laidOut])
  const stands = usePainted(laidOut)
  const spots = marks.map((mark, index) => spotOf(boxOn(mark.box, size), dots[index].spot))
  const held = marks.some((mark) => mark.pressed && !mark.active)
  return (
    <>
      {marks.map((mark, index) => {
        const box = boxOn(mark.box, WHOLE)
        const { spot, opens, grows } = dots[index]
        const roomIn = [settledView, view].find((part) => part && seen(part, spots[index]))
        const room = roomIn ? widthFor(widths.get(mark.words ?? '') ?? Infinity, roomFor(spots[index], opens, roomIn)) : undefined
        const shown = mark.active || Boolean(mark.pressed)
        const frame = {
          ...mark.data,
          'data-active': shown || undefined,
          'aria-label': mark.name,
          className: cn(placeFrame((shown && !mark.arrives) || Boolean(mark.outlined)), !laidOut && 'opacity-0'),
          style: { left: `${box.left}%`, top: `${box.top}%`, width: `${box.width}%`, height: `${box.height}%` },
        }
        const marker = (
          <PlaceMarker
            mark={mark.sign}
            label={mark.words}
            open={shown}
            opens={opens}
            grows={grows}
            quiet={mark.quiet}
            light={held && !mark.pressed}
            room={room}
            arrives={mark.arrives}
            glides={stands && width === size.width}
            onMeasure={measured}
            style={{ ...spotWithin(spot, FRAME_WIDTH), opacity: mark.toldElsewhere ? 0 : undefined }}
          />
        )
        if (!mark.press) {
          return (
            <div key={mark.key} role="img" aria-hidden={repeated || undefined} {...frame}>
              {marker}
            </div>
          )
        }
        return (
          // eslint-disable-next-line grid/click-label -- `data` carries the name
          <button
            key={mark.key}
            type="button"
            aria-hidden={repeated || undefined}
            tabIndex={repeated ? -1 : undefined}
            aria-pressed={mark.pressed}
            onPointerEnter={() => mark.preview?.(true)}
            onPointerLeave={() => mark.preview?.(false)}
            onFocus={(event) => {
              if (event.currentTarget.matches(':focus-visible')) event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: scrollTravel() })
              mark.preview?.(true)
            }}
            onBlur={() => mark.preview?.(false)}
            onClick={mark.press}
            {...frame}
            className={cn(frame.className, 'cursor-pointer outline-none!', FOCUSED_DOT)}
          >
            {marker}
          </button>
        )
      })}
    </>
  )
}
