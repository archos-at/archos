'use client'

import type { CSSProperties, JSX } from 'react'
import { useLayoutEffect, useRef } from 'react'
import { cn } from '@/lib/utils'

const WORDS_MAX = 384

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
  room,
  towards,
  onMeasure,
  style,
}: {
  mark: number | string
  /** Without words the dot only turns light when it is looked at. */
  label?: string
  open: boolean
  opens: 'left' | 'right'
  grows?: 'up' | 'down'
  quiet?: boolean
  /** Only looked at while another place is held: its words open light, the held one's stay dark. */
  light?: boolean
  glides?: boolean
  /** How wide the words may be, in pixels; past it they take a second line. */
  room?: number
  /** Where a place out of view lies from here, in degrees from the right, clockwise. */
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
    onMeasure(label, node.offsetWidth)
    node.style.maxWidth = maxWidth
  }, [label, onMeasure])
  const toRight = opens === 'right'
  return (
    <span aria-hidden data-slot="place-marker" data-keeps-its-size="" data-open={open || undefined} className={cn('absolute size-0 drop-shadow-sm', glides && 'duration-base transition-[left,top] ease-entrance motion-reduce:transition-none')} style={style}>
      {towards !== undefined && (
        <span className="absolute" style={{ rotate: `${towards}deg` }}>
          <span className="border-l-paper-ink absolute top-[-6px] left-[14px] border-y-[6px] border-l-[7px] border-y-transparent" />
        </span>
      )}
      {label && (
        <span
          ref={words}
          className={cn(
            light ? 'bg-paper-ink-foreground text-paper-ink border-paper-ink rounded-[13px] border [corner-shape:round]' : 'bg-paper-ink text-paper-ink-foreground',
            grows === 'up' ? '-bottom-[13px]' : '-top-[13px]',
            'absolute flex min-h-[26px] w-max items-center py-[4.5px] text-xs text-left leading-[17px] font-medium',
            'transition-[clip-path] ease-entrance motion-reduce:transition-none',
            toRight ? '-left-[13px] pr-3 pl-[31px]' : '-right-[13px] pr-[31px] pl-3',
            open ? 'duration-base' : 'duration-snap pointer-events-none',
          )}
          style={{ clipPath: open ? 'inset(0 round 13px)' : closedOverDot(toRight, grows), maxWidth: Math.min(room ?? WORDS_MAX, WORDS_MAX) }}
        >
          <span className="line-clamp-3">{label}</span>
        </span>
      )}
      <span
        data-slot="place-marker-dot"
        className={cn(
          'duration-snap absolute -top-2.5 -left-2.5 flex size-5 items-center justify-center rounded-full text-[11px] leading-none font-semibold tabular-nums transition-colors ease-out motion-reduce:transition-none',
          quiet || (open && !light) ? 'bg-paper-ink-foreground text-paper-ink ring-paper-ink' : 'bg-paper-ink text-paper-ink-foreground ring-paper-ink-foreground',
          quiet ? 'ring-1' : 'ring-[1.5px]',
        )}
      >
        {mark}
      </span>
    </span>
  )
}
