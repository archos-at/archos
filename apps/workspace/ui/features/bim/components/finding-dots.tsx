'use client'

import type { JSX } from 'react'
import { useLayoutEffect, useRef, useState } from 'react'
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

const PILL_ROOM_PX = 240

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

function Dot({ pin, number, words, quiet, chosen, open, press, point }: FindingDot): JSX.Element {
  const spot = useRef<HTMLDivElement>(null)
  const [opens, setOpens] = useState<'left' | 'right'>('right')
  useLayoutEffect(() => {
    if (!open || chosen || !spot.current) return
    const stage = spot.current.closest('[data-testid="model-view"]')
    const cover = stage?.querySelector('[data-viewer-cover="right"]')?.getBoundingClientRect()
    const edge = cover?.width ? cover.left : (stage?.getBoundingClientRect().right ?? Infinity)
    setOpens(spot.current.getBoundingClientRect().left + PILL_ROOM_PX > edge ? 'left' : 'right')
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
        <PlaceMarker mark={number} label={words} quiet={quiet} open={open} opens={opens} style={{ left: '50%', top: '50%' }} />
      </button>
    </div>
  )
}
