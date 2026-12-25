'use client'

import type { ComponentProps, JSX, ReactNode } from 'react'
import { Popover, PopoverContent } from '@ui-sdk/react/popover'
import { Toggle } from '@ui-sdk/react/toggle'
import * as Parts from '@ui-sdk/react/toolbar'
import { FIELD_FOCUS_RING } from '@/components/ui/focus-ring'
import { cn } from '@/lib/utils'

type Styled<Props> = Omit<Props, 'className'> & { className?: string }

const CONTROL =
  'text-muted-foreground hover:bg-hover hover:text-foreground inline-flex h-7 shrink-0 items-center justify-center rounded-[5px] transition-colors duration-quick data-disabled:pointer-events-none data-disabled:opacity-50 data-open:bg-accent data-open:text-foreground contrast-more:text-foreground pointer-coarse:h-11 [&_svg]:size-3.5 [&_svg]:shrink-0'

const ICON = 'w-7 pointer-coarse:w-11'
const WORD = 'gap-1 px-2 text-xs'

export function Toolbar({ className, ...props }: Styled<ComponentProps<typeof Parts.Toolbar>>): JSX.Element {
  return (
    <Parts.Toolbar
      className={cn('bg-popover inline-flex items-center gap-0.5 rounded-surface p-[3px] shadow-md contrast-more:border contrast-more:border-foreground/40', className)}
      {...props}
    />
  )
}

export function ToolbarButton({ className, word = false, ...props }: Styled<ComponentProps<typeof Parts.ToolbarButton>> & { word?: boolean }): JSX.Element {
  return <Parts.ToolbarButton className={cn(CONTROL, word ? WORD : ICON, className)} {...props} />
}

export function ToolbarToggle({ className, ...props }: Styled<ComponentProps<typeof Toggle>>): JSX.Element {
  return <Toggle className={cn(CONTROL, ICON, 'data-pressed:bg-accent data-pressed:text-foreground', className)} {...props} />
}

export function ToolbarSeparator({ className, ...props }: Styled<ComponentProps<typeof Parts.ToolbarSeparator>>): JSX.Element {
  return <Parts.ToolbarSeparator className={cn('bg-border contrast-more:bg-foreground/40 mx-0.5 h-4 w-px shrink-0', className)} {...props} />
}

export function ToolbarInput({ className, ...props }: Styled<ComponentProps<typeof Parts.ToolbarInput>>): JSX.Element {
  return (
    <Parts.ToolbarInput
      className={cn(
        'border-input bg-input-background text-foreground placeholder:text-muted-foreground h-7 min-w-0 rounded-[5px] border px-2 text-xs pointer-coarse:h-11 pointer-coarse:text-base',
        FIELD_FOCUS_RING,
        className
      )}
      {...props}
    />
  )
}

type PopoverAnchor = ComponentProps<typeof PopoverContent>['anchor']

export function ToolbarPopover({ anchor, label, side = 'top', children }: { anchor: PopoverAnchor; label: string; side?: 'top' | 'bottom'; children: ReactNode }): JSX.Element {
  return (
    <Popover open dismissible={false}>
      <PopoverContent anchor={anchor} side={side} align="start" sideOffset={8} collisionPadding={8} initialFocus="none" finalFocus="none" aria-label={label} className="z-40">
        {children}
      </PopoverContent>
    </Popover>
  )
}
