import type { JSX } from 'react'

import { cn } from '@/lib/utils'
import { isYourTurn, type ConversationActivity } from '@/lib/turns/conversation-activity'

/** „Your turn“: the one dot of the chat lists, and the only colour in them. */
export function YourTurnDot({ onInk = false, className }: { onInk?: boolean; className?: string }): JSX.Element {
  return (
    <span
      aria-hidden
      data-slot="your-turn-dot"
      className={cn(onInk ? 'bg-your-turn-on-ink' : 'bg-your-turn', 'block size-1.5 shrink-0 rounded-full', className)}
    />
  )
}

/** An unread answer has no mark, its name stands in ink. The caller says the state in words. */
export function ChatStateMark({
  state,
  still = false,
  className,
}: {
  state: ConversationActivity | null | undefined
  still?: boolean
  className?: string
}): JSX.Element | null {
  if (isYourTurn(state)) return <YourTurnDot className={className} />
  if (state !== 'working') return null
  return (
    <svg
      viewBox="0 0 12 12"
      fill="none"
      strokeWidth="1.25"
      aria-hidden
      data-slot="chat-working-ring"
      className={cn('stroke-muted-foreground size-3 shrink-0', !still && 'animate-spin motion-reduce:animate-none', className)}
    >
      <circle cx="6" cy="6" r="4.4" className="opacity-30" />
      <path d="M6 1.6A4.4 4.4 0 0 1 10.4 6" strokeLinecap="round" />
    </svg>
  )
}
