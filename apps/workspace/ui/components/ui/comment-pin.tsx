import * as React from 'react'
import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { FOCUS_RING } from '@/components/ui/focus-ring'

export const COMMENT_PIN_ON_POINT = '-translate-y-full'

export type PinTip = 'bottom-left' | 'bottom-right' | 'top-left' | 'top-right'

const TIP_CORNER: Record<PinTip, string> = {
  'bottom-left': 'rounded-bl-none',
  'bottom-right': 'rounded-br-none',
  'top-left': 'rounded-tl-none',
  'top-right': 'rounded-tr-none',
}

export interface CommentPinProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  number?: number | string
  color?: string
  proposed?: boolean
  /** The agent found it: a dashed edge, and the pressed grey rather than its ink while it waits on the viewer. A proposal is found too. */
  found?: boolean
  done?: boolean
  active?: boolean
  pending?: boolean
  ghost?: boolean
  unread?: boolean
  /** Waits on the viewer: a person's pin fills ochre inside its ink, an agent's proposal with the pressed grey. */
  forYou?: boolean
  /** Outside the work the list has open: a 6 px dot at half strength that keeps the pin's fill and edge. */
  outside?: boolean
  onPlan?: boolean
  /** Which corner of the drop is its tip: the one towards its point. */
  tip?: PinTip
  stack?: number
  as?: 'button' | 'span'
}

export const CommentPin = React.forwardRef<HTMLButtonElement, CommentPinProps>(function CommentPin(
  {
    number,
    color = 'var(--paper-ink)',
    proposed,
    found,
    done,
    active,
    pending,
    ghost,
    unread,
    forYou,
    outside,
    onPlan,
    tip = 'bottom-left',
    stack,
    as = 'button',
    className,
    style,
    type = 'button',
    ...props
  },
  ref
) {
  const dashed = proposed || found
  const waiting = forYou && !done && !ghost
  const filled = (active || waiting) && !dashed && !ghost && !pending
  const pressedFill = waiting && dashed
  const corner = TIP_CORNER[tip]
  const classes = outside
    ? cn(
        'relative inline-flex size-1.5 rounded-full opacity-50',
        dashed ? 'border border-dashed' : 'border-[1.5px]',
        pressedFill ? 'bg-paper-pressed' : !filled && 'bg-white',
        className
      )
    : cn(
        'relative inline-flex h-6 min-w-6 items-center justify-center rounded-full font-mono text-[11px] leading-none font-semibold tabular-nums',
        corner,
        'border-2 transition-[scale,background-color,color] duration-snap ease-out motion-reduce:transition-none',
        (stack !== undefined || Number(number) >= 100) && 'px-1',
        dashed && 'border-dashed',
        ghost && 'border-dotted bg-white/45 shadow-none',
        ghost && active && 'bg-white',
        filled ? 'text-white' : pressedFill ? 'bg-paper-pressed text-neutral-900' : !ghost && 'bg-white text-neutral-900',
        onPlan && !ghost && 'ring-paper-ink-foreground shadow-sm ring-1',
        as === 'button' && 'hover:scale-110',
        active && 'scale-110 shadow-md',
        pending && 'shadow-md',
        className
      )
  const pinStyle: React.CSSProperties = {
    borderColor: color,
    ...(ghost && !filled ? { color } : {}),
    ...(filled ? { backgroundColor: waiting ? 'var(--paper-turn)' : color } : {}),
    ...style,
  }
  const face = outside ? null : stack !== undefined ? (
    `${stack}×`
  ) : done ? (
    <Check className="size-3" strokeWidth={3} aria-hidden />
  ) : pending || number === undefined ? null : (
    number
  )
  const behind = stack !== undefined && !outside ? (
    <span aria-hidden className={cn('absolute -top-[5px] -right-[5px] -z-10 size-full rounded-full border-2 bg-white', corner)} style={{ borderColor: color }} />
  ) : null
  const dot = unread && !outside ? (
    <span
      data-slot="comment-pin-unread"
      aria-hidden
      className="absolute -top-1 -right-1 size-2.5 rounded-full border-2 border-white bg-paper-ink"
    />
  ) : null
  if (as === 'span') {
    return (
      <span data-slot="comment-pin" data-pending={pending || undefined} aria-hidden className={cn(classes, 'pointer-events-none')} style={pinStyle}>
        {behind}
        {face}
        {dot}
      </span>
    )
  }
  return (
    <button
      ref={ref}
      type={type}
      data-slot="comment-pin"
      data-active={active || undefined}
      data-pending={pending || undefined}
      data-proposed={proposed || undefined}
      data-ghost={ghost || undefined}
      data-unread={unread || undefined}
      data-for-you={waiting || undefined}
      data-outside={outside || undefined}
      className={cn(classes, FOCUS_RING)}
      style={pinStyle}
      {...props}
    >
      {behind}
      {face}
      {dot}
    </button>
  )
})
