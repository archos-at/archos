'use client'

import type { CSSProperties, JSX } from 'react'
import { useLayoutEffect, useRef } from 'react'
import { cn } from '@/lib/utils'

/** A dot on the drawing that opens to its words, out of the dot itself: the number never leaves its spot. Placed by its centre. */
export function PlaceMarker({
  mark,
  label,
  open,
  opens,
  quiet = false,
  glides = false,
  onMeasure,
  style,
}: {
  mark: number | string
  /** Without words the dot only turns light when it is looked at. */
  label?: string
  open: boolean
  opens: 'left' | 'right'
  quiet?: boolean
  glides?: boolean
  onMeasure?: (label: string, width: number) => void
  style?: CSSProperties
}): JSX.Element {
  const words = useRef<HTMLSpanElement | null>(null)
  useLayoutEffect(() => {
    if (words.current && label) onMeasure?.(label, words.current.offsetWidth)
  }, [label, onMeasure])
  const toRight = opens === 'right'
  const folded = `inset(4px ${toRight ? 'calc(100% - 22px) 4px 4px' : '4px 4px calc(100% - 22px)'} round 9px)`
  return (
    <span aria-hidden data-slot="place-marker" data-open={open || undefined} className={cn('absolute size-0 [scale:calc(1/var(--sheet-scale,1))] drop-shadow-sm', glides && 'duration-base transition-[left,top] ease-entrance motion-reduce:transition-none')} style={style}>
      {label && (
        <span
          ref={words}
          className={cn(
            'bg-paper-ink text-paper-ink-foreground absolute -top-[13px] flex h-[26px] w-max max-w-[min(24rem,70vw)] items-center text-xs font-medium',
            '[clip-path:var(--pill)] transition-[clip-path] ease-entrance in-data-sheet-moving:[clip-path:var(--pill-folded)] in-data-sheet-moving:transition-none motion-reduce:transition-none',
            toRight ? '-left-[13px] pr-3 pl-[31px]' : '-right-[13px] pr-[31px] pl-3',
            open ? 'duration-base' : 'duration-snap pointer-events-none',
          )}
          style={{ '--pill': open ? 'inset(0 round 13px)' : folded, '--pill-folded': folded } as CSSProperties}
        >
          <span className="truncate">{label}</span>
        </span>
      )}
      <span
        className={cn(
          'duration-snap absolute -top-2.5 -left-2.5 flex size-5 items-center justify-center rounded-full text-[11px] leading-none font-semibold tabular-nums transition-colors ease-out motion-reduce:transition-none',
          quiet || open ? 'bg-paper-ink-foreground text-paper-ink ring-paper-ink' : 'bg-paper-ink text-paper-ink-foreground ring-paper-ink-foreground',
          quiet ? 'ring-1' : 'ring-[1.5px]',
        )}
      >
        {mark}
      </span>
    </span>
  )
}
