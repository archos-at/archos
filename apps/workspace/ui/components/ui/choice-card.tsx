'use client'

import * as React from 'react'
import * as RadioGroupPrimitive from '@radix-ui/react-radio-group'
import type { LucideIcon } from 'lucide-react'

import { cn } from '@/lib/utils'
import { FOCUS_RING } from '@/components/ui/focus-ring'

const ChoiceCardGroup = React.forwardRef<
  React.ElementRef<typeof RadioGroupPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof RadioGroupPrimitive.Root>
>(({ className, ...props }, ref) => (
  <RadioGroupPrimitive.Root
    ref={ref}
    data-slot="choice-card-group"
    className={cn('grid grid-cols-2 gap-2 sm:grid-cols-4', className)}
    {...props}
  />
))
ChoiceCardGroup.displayName = 'ChoiceCardGroup'

export interface ChoiceCardProps
  extends Omit<React.ComponentPropsWithoutRef<typeof RadioGroupPrimitive.Item>, 'children'> {
  icon?: LucideIcon
  label: string
  hint?: string
}

const ChoiceCard = React.forwardRef<React.ElementRef<typeof RadioGroupPrimitive.Item>, ChoiceCardProps>(
  ({ className, icon: Icon, label, hint, ...props }, ref) => (
    <RadioGroupPrimitive.Item
      ref={ref}
      data-slot="choice-card"
      className={cn(
        'group/choice bg-card text-foreground flex min-h-[88px] flex-col items-start gap-1.5 rounded-control border p-3 text-left',
        'transition-[background-color,border-color,opacity,scale] duration-quick ease-out motion-reduce:transition-none',
        'hover:bg-sheet-hover active:scale-[0.98] active:duration-snap motion-reduce:active:scale-100',
        'data-[state=checked]:border-primary data-[state=checked]:bg-primary/5',
        'disabled:cursor-not-allowed disabled:opacity-50',
        FOCUS_RING,
        className,
      )}
      {...props}
    >
      {Icon && (
        <span
          aria-hidden
          className={cn(
            'bg-muted text-muted-foreground flex size-7 items-center justify-center rounded-control transition-colors duration-quick',
            'group-data-[state=checked]/choice:bg-primary group-data-[state=checked]/choice:text-primary-foreground',
          )}
        >
          <Icon className="size-4" />
        </span>
      )}
      <span className="text-sm leading-tight font-medium">{label}</span>
      {hint && <span className="text-muted-foreground text-xs leading-snug">{hint}</span>}
    </RadioGroupPrimitive.Item>
  ),
)
ChoiceCard.displayName = 'ChoiceCard'

export { ChoiceCard, ChoiceCardGroup }
