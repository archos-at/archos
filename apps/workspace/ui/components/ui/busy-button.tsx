'use client'

import * as React from 'react'
import { GlyphSwap } from '@/components/motion/swap'
import { Button, type ButtonProps } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { StackedLabel } from '@/components/ui/stacked-label'
import { useDelayedFlag } from '@/hooks/use-transient-flag'
import { cn } from '@/lib/utils'

export interface BusyButtonProps extends Omit<ButtonProps, 'loading' | 'children'> {
  busy?: boolean
  blocked?: boolean
  children: string
  busyLabel: string
  icon?: React.ReactNode
  labelClassName?: string
}

export const BusyButton = React.forwardRef<HTMLButtonElement, BusyButtonProps>(
  ({ busy = false, blocked = false, busyLabel, icon, children, className, labelClassName, onClick, ...props }, ref) => {
    const showBusy = useDelayedFlag(busy)
    const dimmed = useDelayedFlag(blocked && !busy)
    const waiting = busy || blocked
    return (
      <Button
        ref={ref}
        {...props}
        aria-disabled={waiting || undefined}
        aria-busy={busy || undefined}
        data-busy={showBusy || undefined}
        className={cn('aria-disabled:cursor-default', dimmed && 'opacity-60', className)}
        onClick={(event) => {
          if (waiting) {
            event.preventDefault()
            return
          }
          onClick?.(event)
        }}
      >
        {icon ? (
          <GlyphSwap name={showBusy ? 'busy' : 'idle'}>{showBusy ? <Spinner size="sm" aria-hidden="true" /> : icon}</GlyphSwap>
        ) : (
          showBusy && <Spinner size="sm" aria-hidden="true" className="hidden" />
        )}
        <StackedLabel busy={showBusy} idle={children} working={busyLabel} className={cn(icon && 'text-start', labelClassName)} />
      </Button>
    )
  }
)
BusyButton.displayName = 'BusyButton'
