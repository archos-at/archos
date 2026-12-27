'use client'

import type { CSSProperties, JSX } from 'react'
import { useLayoutEffect, useRef, useState } from 'react'
import { motionTravel } from '@/components/motion'
import { cn } from '@/lib/utils'

const WORDS_MAX = 384
const PART_OF_A_PIXEL = 1
const SETTLES_S = 0.15
const AFTER_THE_GLIDE = `${(motionTravel.duration ?? 0) + SETTLES_S}s`
const NUMBERED_NAME = /(\p{L}) (\d)/gu

const closedOverDot = (toRight: boolean, grows: 'up' | 'down'): string => {
  const rest = 'calc(100% - 22px)'
  const [top, bottom] = grows === 'up' ? [rest, '4px'] : ['4px', rest]
  const [right, left] = toRight ? [rest, '4px'] : ['4px', rest]
  return `inset(${top} ${right} ${bottom} ${left} round 9px)`
}

/** A dot on the drawing that opens to its words, out of the dot itself: the number never leaves its spot. Placed by its centre. */
export function PlaceMarker({
  mark,
  label,
  open,
  opens,
  grows = 'down',
  quiet = false,
  light = false,
  glides = false,
  arrives,
  room,
  towards,
  onMeasure,
  style,
}: {
  mark: number | string
  label?: string
  open: boolean
  opens: 'left' | 'right'
  grows?: 'up' | 'down'
  quiet?: boolean
  light?: boolean
  glides?: boolean
  arrives?: 'at-once' | 'after-the-glide'
  room?: number
  towards?: number
  onMeasure?: (label: string, width: number) => void
  style?: CSSProperties
}): JSX.Element {
  const words = useRef<HTMLSpanElement | null>(null)
  useLayoutEffect(() => {
    const node = words.current
    if (!node || !label || !onMeasure) return
    const { maxWidth } = node.style
    node.style.maxWidth = `${WORDS_MAX}px`
    onMeasure(label, node.offsetWidth + PART_OF_A_PIXEL)
    node.style.maxWidth = maxWidth
  }, [label, onMeasure])
  const [glidedTo] = useState(arrives === 'after-the-glide')
  const toRight = opens === 'right'
  const folded = closedOverDot(toRight, grows)
  return (
    <span aria-hidden data-slot="place-marker" data-keeps-its-size="" data-open={open || undefined} className={cn('absolute size-0 drop-shadow-sm', glides && 'duration-base transition-[left,top] ease-entrance motion-reduce:transition-none', glidedTo && 'animate-arrive motion-reduce:animate-none')} style={glidedTo ? { ...style, animationDelay: AFTER_THE_GLIDE, animationFillMode: 'backwards' } : style}>
      {towards !== undefined && (
        <span className="absolute" style={{ rotate: `${towards}deg` }}>
          <span className="border-l-paper-ink absolute top-[-6px] left-[14px] border-y-[6px] border-l-[7px] border-y-transparent" />
        </span>
      )}
      {label && (
        <span
          key={arrives ? 'arrives' : opens}
          ref={words}
          className={cn(
            light ? 'bg-paper-ink-foreground text-paper-ink border-paper-ink rounded-[13px] border [corner-shape:round]' : 'bg-paper-ink text-paper-ink-foreground',
            grows === 'up' ? '-bottom-[13px]' : '-top-[13px]',
            'absolute flex min-h-[26px] w-max items-center py-[4.5px] text-xs text-left leading-[17px] font-medium',
            '[clip-path:var(--pill)] transition-[clip-path] ease-entrance in-data-sheet-moving:[clip-path:var(--pill-closed)] in-data-sheet-moving:transition-none motion-reduce:transition-none',
            toRight ? '-left-[13px] pr-3 pl-[31px]' : '-right-[13px] pr-[31px] pl-3',
            open ? 'duration-base' : 'duration-snap pointer-events-none',
            arrives && open && 'animate-pill-opens motion-reduce:animate-none',
          )}
          style={{ '--pill': open ? 'inset(0 round 13px)' : folded, '--pill-closed': folded, animationDelay: glidedTo ? AFTER_THE_GLIDE : undefined, maxWidth: Math.min(room ?? WORDS_MAX, WORDS_MAX) } as CSSProperties}
        >
          <span className="line-clamp-3 text-balance">{label.replace(NUMBERED_NAME, '$1\u00a0$2')}</span>
        </span>
      )}
      <span
        data-slot="place-marker-dot"
        className={cn(
          'duration-snap absolute -top-2.5 -left-2.5 flex size-5 items-center justify-center rounded-full leading-none font-semibold tabular-nums transition-colors ease-out motion-reduce:transition-none',
          String(mark).length > 2 ? 'text-[9px]' : 'text-[11px]',
          quiet || (open && !light) ? 'bg-paper-ink-foreground text-paper-ink ring-paper-ink' : 'bg-paper-ink text-paper-ink-foreground ring-paper-ink-foreground',
          quiet ? 'ring-1' : 'ring-[1.5px]',
        )}
      >
        {mark}
      </span>
    </span>
  )
}
