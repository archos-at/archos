'use client'

import type { JSX } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { prefersReducedMotion } from '@/components/motion'
import { PlaceMarker } from '@/components/place-marks'
import { cn } from '@/lib/utils'

export interface FindingDot {
  pin: string
  number: number
  words: string
  quiet: boolean
  chosen: boolean
  open: boolean
  press: () => void
  point: (on: boolean) => void
}

/** A chosen dot opens its label once the flight to it has all but landed. */
const ARRIVES_MS = 640
const EDGE_GAP_PX = 12

/** What the check points at on the model. The canvas places each dot, so it stays hidden until the first time. */
export function FindingDots({ dots }: { dots: readonly FindingDot[] }): JSX.Element {
  return (
    <>
      {dots.map((dot) => (
        <Dot key={dot.pin} {...dot} />
      ))}
    </>
  )
}

type Side = 'left' | 'right'

/** The side a label opens to: the one it has as long as it fits there, else the one with more room. */
export function sideWithRoom(room: Record<Side, number>, width: number, held: Side): Side {
  if (room[held] >= width + EDGE_GAP_PX) return held
  return room.right >= room.left || room.right >= width + EDGE_GAP_PX ? 'right' : 'left'
}

export function placeWithRoom(room: Record<Side, number>, width: number, held: Side): { opens: Side; room?: number } {
  const opens = sideWithRoom(room, width, held)
  const most = room[opens] - EDGE_GAP_PX
  return most < width ? { opens, room: most } : { opens }
}

function roomAround(spot: HTMLElement | null): Record<Side, number> {
  const stage = spot?.closest('[data-testid="model-view"]')
  if (!spot || !stage) return { left: 0, right: Infinity }
  const whole = stage.getBoundingClientRect()
  const cover = stage.querySelector('[data-viewer-cover="right"]')?.getBoundingClientRect()
  const at = spot.getBoundingClientRect().left
  return { left: at - whole.left, right: (cover?.width ? cover.left : whole.right) - at }
}

function Dot({ pin, number, words, quiet, chosen, open, press, point }: FindingDot): JSX.Element {
  const spot = useRef<HTMLDivElement>(null)
  const [{ opens, room }, setPlace] = useState<{ opens: Side; room?: number }>({ opens: 'right' })
  const width = useRef(0)
  const measure = useCallback((_: string, px: number) => {
    width.current = Math.max(width.current, px)
  }, [])
  const [arrived, setArrived] = useState(false)
  const shown = useRef(false)
  shown.current = arrived
  useEffect(() => {
    if (!open) {
      setArrived(false)
      return
    }
    const wait = chosen && !prefersReducedMotion() ? ARRIVES_MS : 0
    let turned = 0
    const timer = setTimeout(() => {
      flushSync(() => setPlace((held) => placeWithRoom(roomAround(spot.current), width.current, shown.current ? held.opens : 'right')))
      turned = requestAnimationFrame(() => setArrived(true))
    }, wait)
    return () => {
      clearTimeout(timer)
      cancelAnimationFrame(turned)
    }
  }, [open, chosen])
  return (
    <div ref={spot} data-pin-id={pin} className={cn('absolute top-0 left-0 size-0', open && 'z-10')} style={{ visibility: 'hidden' }}>
      <button
        type="button"
        aria-label={`${number}. ${words}`}
        aria-pressed={chosen}
        data-testid="finding-dot"
        data-attr="model-check-dot"
        className="pointer-events-auto absolute -top-3 -left-3 size-6 rounded-full pointer-coarse:-top-[22px] pointer-coarse:-left-[22px] pointer-coarse:size-11"
        onClick={press}
        onPointerEnter={() => point(true)}
        onPointerLeave={() => point(false)}
        onFocus={() => point(true)}
        onBlur={() => point(false)}
      >
        <PlaceMarker key={opens} mark={number} label={words} quiet={quiet} open={open && arrived} opens={opens} room={room} onMeasure={measure} style={{ left: '50%', top: '50%' }} />
      </button>
    </div>
  )
}
