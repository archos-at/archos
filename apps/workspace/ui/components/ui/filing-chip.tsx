'use client'

import { forwardRef, type ButtonHTMLAttributes, type HTMLAttributes, type JSX } from 'react'
import { cn } from '@/lib/utils'
import { FOCUS_RING } from './focus-ring'
import { PRESSABLE } from './press'
import { AgentGlyph } from './agent-glyph'

export function NewMark({ className, ...props }: HTMLAttributes<HTMLSpanElement>): JSX.Element {
  return (
    <span
      data-slot="new-mark"
      className={cn(
        'border-strong text-muted-foreground inline-flex shrink-0 items-center rounded-control border border-dashed px-1 text-[10px] font-medium leading-[14px] tracking-[0.02em] whitespace-nowrap',
        className
      )}
      {...props}
    />
  )
}

export interface FilingChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  target: string
  newLabel?: string
}

export const FilingChip = forwardRef<HTMLButtonElement, FilingChipProps>(function FilingChip(
  { target, newLabel, className, type = 'button', ...props },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-haspopup="dialog"
      data-slot="filing-chip"
      className={cn(
        'border-strong bg-card text-foreground -my-1 inline-flex h-6 min-w-0 max-w-full cursor-pointer items-center gap-1 rounded-control border border-dashed pl-[3px] pr-2 text-[11px] font-medium leading-none',
        'hover:bg-sheet-hover aria-expanded:bg-accent hover:border-solid aria-expanded:border-solid',
        PRESSABLE,
        'animate-in fade-in-0 motion-reduce:animate-none',
        'touch-target',
        FOCUS_RING,
        className
      )}
      {...props}
    >
      <AgentGlyph size="xs" className="size-4" />
      <span className="min-w-0 truncate">
        <span aria-hidden>→ </span>
        {target}
      </span>
      {newLabel && <NewMark>{newLabel}</NewMark>}
    </button>
  )
})
