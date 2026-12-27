import type { CSSProperties, JSX } from 'react'
import type { PinTip } from '@/components/ui/comment-pin'
import { cn } from '@/lib/utils'
import type { TagSpot } from '../../../lib/plan-tag-layout'

const share = (value: number): string => `${value * 100}%`

export const ledAt = (x: number, y: number, spot: Pick<TagSpot, 'dx' | 'dy'>): CSSProperties => ({
  left: `calc(${share(x)} + ${spot.dx}px)`,
  top: `calc(${share(y)} + ${spot.dy}px)`,
})

/** The corner of a pin that faces its point, `end` being the way from the point to the pin's middle. */
export const tipTowards = (end: { x: number; y: number }): PinTip =>
  `${end.y > 0 ? 'top' : 'bottom'}-${end.x < 0 ? 'right' : 'left'}`

/** A dot in the tag's ink on its point and a 1 px leader to its body's middle, both haloed in paper. */
export function TagLeader({
  x,
  y,
  end,
  ink,
  className,
}: {
  x: number
  y: number
  end: { x: number; y: number }
  ink: string
  className?: string
}): JSX.Element {
  const at = { left: share(x), top: share(y) }
  return (
    <>
      <span
        aria-hidden
        data-testid="plan-tag-leader"
        className={cn('ring-paper-ink-foreground/80 pointer-events-none absolute h-px origin-left -translate-y-1/2 ring-1', className)}
        style={{ ...at, width: Math.hypot(end.x, end.y), rotate: `${Math.atan2(end.y, end.x)}rad`, backgroundColor: ink }}
      />
      <span
        aria-hidden
        data-testid="plan-tag-dot"
        className={cn(
          'ring-paper-ink-foreground pointer-events-none absolute size-[5px] -translate-x-1/2 -translate-y-1/2 rounded-full ring-1',
          className
        )}
        style={{ ...at, backgroundColor: ink }}
      />
    </>
  )
}
