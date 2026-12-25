'use client'

import type { JSX } from 'react'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { scrollTravel } from '@/components/motion/reduced-motion'
import { cn } from '@/lib/utils'
import { edgeOf, placeDots, roomFor, seen, spotOf, type MarkPlacement, type PixelBox, type Point, type SheetInk, type SheetSize, type SheetView } from './dot-places'
import { FRAME_WIDTH, placeFrame } from './place-frame'
import { PlaceMarker } from './place-marker'
import { useSettled } from './use-settled'

/** A place ARCHOS points at, in shares of the sheet. */
export interface PlaceMark {
  key: string
  sign: number | string
  /** What the pill says; left out, the place shows its dot and its frame only. */
  words?: string
  /** How the place is announced. */
  name: string
  box: { x: number; y: number; w: number; h: number }
  quiet?: boolean
  active: boolean
  pressed?: boolean
  preview?: (on: boolean) => void
  press?: () => void
  data?: Record<`data-${string}`, string | number>
}

export interface PlaceMarksProps {
  marks: readonly PlaceMark[]
  /** The sheet as it is drawn, in pixels; the parent is positioned and exactly this large. */
  size: SheetSize
  /** What is drawn where, so that dots and words keep off it (`sheetInk`). */
  ink: SheetInk
  /** False until the sheet was read: the dots appear once they know where they stand. */
  ready?: boolean
  /** The part of the sheet on screen, in its drawn pixels: words stay inside it, and a place outside it is told at its edge. */
  view?: SheetView | null
  /** A second copy of marks that stand elsewhere already: only a pointer reaches it. */
  repeated?: boolean
}

/** The ring stands on the dot, which is what is pressed, not on the outline of the place. */
const FOCUSED_DOT =
  'focus-visible:[&_[data-slot=place-marker-dot]]:outline-2 focus-visible:[&_[data-slot=place-marker-dot]]:outline-offset-2 focus-visible:[&_[data-slot=place-marker-dot]]:outline-ring'

const share = (value: number): number => (Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : 0)

const boxOn = ({ x, y, w, h }: PlaceMark['box'], { width, height }: SheetSize): PixelBox => ({
  left: share(x) * width,
  top: share(y) * height,
  width: Math.min(share(w), 1 - share(x)) * width,
  height: Math.min(share(h), 1 - share(y)) * height,
})

const NO_WIDTHS: ReadonlyMap<string, number> = new Map()
const NO_DOTS: readonly MarkPlacement[] = []

/** Each place shows its dot. Its words and its frame appear only while someone looks at it, so the drawing stays readable. */
export function PlaceMarks({ marks, size, ink, ready = true, view = null, repeated = false }: PlaceMarksProps): JSX.Element {
  const [widths, setWidths] = useState(NO_WIDTHS)
  const measured = useCallback((words: string, width: number) => {
    setWidths((known) => (known.get(words) === width ? known : new Map(known).set(words, width)))
  }, [])
  const shape = JSON.stringify(marks.map(({ key, box: { x, y, w, h }, words }) => [key, x, y, w, h, words ?? '']))
  const stood = useRef({ shape: '', dots: NO_DOTS })
  const width = useSettled(size.width)
  const height = width * (size.height / size.width)
  const settledView = width === size.width ? view : null
  const dots = useMemo(() => {
    const sheet = { width, height }
    const places = JSON.parse(shape) as Array<[string, number, number, number, number, string]>
    return placeDots(
      places.map(([, x, y, w, h]) => boxOn({ x, y, w, h }, sheet)),
      sheet,
      (at, half) => ink(at, half, width),
      places.map(([, , , , , words]) => widths.get(words) ?? 0),
      stood.current.shape === shape ? stood.current.dots : NO_DOTS,
      settledView,
    )
  }, [shape, width, height, ink, widths, settledView])
  useLayoutEffect(() => {
    if (ready) stood.current = { shape, dots }
  }, [shape, dots, ready])
  const spots = marks.map((mark, index) => spotOf(boxOn(mark.box, size), dots[index].spot))
  const away = view ? marks.findIndex((mark, index) => mark.active && !seen(view, spots[index])) : -1
  const held = marks.some((mark) => mark.pressed && !mark.active)
  return (
    <>
      {view && away >= 0 && <PlaceEdge light={held} mark={marks[away]} view={view} spot={spots[away]} />}
      {marks.map((mark, index) => {
        const box = boxOn(mark.box, size)
        const { opens } = dots[index]
        const { x, y } = spots[index]
        const shown = mark.active || Boolean(mark.pressed)
        const frame = {
          ...mark.data,
          'data-active': shown || undefined,
          'aria-label': mark.name,
          className: cn(placeFrame(shown), !ready && 'opacity-0'),
          style: { left: box.left, top: box.top, width: box.width, height: box.height },
        }
        const marker = (
          <PlaceMarker
            mark={mark.sign}
            label={mark.words}
            open={shown && index !== away}
            opens={opens}
            quiet={mark.quiet}
            light={held && !mark.pressed}
            room={view && seen(view, spots[index]) ? roomFor(spots[index], opens, view) : undefined}
            glides={width === size.width}
            onMeasure={measured}
            style={{ left: x - box.left - FRAME_WIDTH, top: y - box.top - FRAME_WIDTH }}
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

/** A place looked at outside the view: its dot and words at the nearest edge, with a tip towards it. */
function PlaceEdge({ light, mark, view, spot }: { light: boolean; mark: PlaceMark; view: SheetView; spot: Point }): JSX.Element {
  const { x, y, towards, opens } = edgeOf(view, spot)
  return (
    <span aria-hidden data-slot="place-edge" className="animate-arrive pointer-events-none absolute z-[4] size-0 motion-reduce:animate-none" style={{ left: x, top: y }}>
      <PlaceMarker mark={mark.sign} label={mark.words} light={light} open opens={opens} room={roomFor({ x, y }, opens, view)} towards={towards} />
    </span>
  )
}
