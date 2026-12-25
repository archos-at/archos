import type { CSSProperties, JSX } from 'react'
import { cn } from '@/lib/utils'

/** The one solid dot for a place the agent points at, the same on the drawing and beside its line. A note a person left is a `CommentPin`. */
export function PlaceDot({
  mark,
  active = false,
  onPlan = false,
  className,
  style,
}: {
  mark: number | string
  active?: boolean
  onPlan?: boolean
  className?: string
  style?: CSSProperties
}): JSX.Element {
  return (
    <span
      aria-hidden
      data-slot="place-dot"
      data-active={active || undefined}
      style={style}
      className={cn(
        'flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] leading-none font-semibold tabular-nums',
        onPlan ? 'bg-paper-ink text-paper-ink-foreground ring-paper-ink-foreground ring-[1.5px]' : 'bg-foreground text-background',
        active && (onPlan ? 'outline-paper-ink outline-2 outline-offset-[1.5px]' : 'outline-foreground outline-2 outline-offset-2'),
        className,
      )}
    >
      {mark}
    </span>
  )
}
