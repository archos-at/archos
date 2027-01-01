'use client'

import type { JSX, ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { WRAPPING_LABEL } from '@/components/ui/control-height'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { cn } from '@/lib/utils'

/** What only a few people need, one press away. */
export const MoreInPlace = ({
  label,
  'data-attr': dataAttr,
  open,
  onOpenChange,
  children,
}: {
  label: ReactNode
  'data-attr': string
  open?: boolean
  onOpenChange?: (open: boolean) => void
  children: ReactNode
}): JSX.Element => (
  <Collapsible open={open} onOpenChange={onOpenChange} className="group/more flex min-w-0 flex-col">
    <CollapsibleTrigger asChild>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={cn(WRAPPING_LABEL.sm, 'text-muted-foreground -ml-2 flex-nowrap items-start justify-start self-start px-2 text-left text-pretty')}
        data-attr={dataAttr}
      >
        <ChevronRight
          className="duration-quick transition-transform ease-out group-data-[state=open]/more:rotate-90 motion-reduce:transition-none"
          aria-hidden
        />
        {label}
      </Button>
    </CollapsibleTrigger>
    <CollapsibleContent className="flex min-w-0 flex-col gap-3 pt-2 pb-3 pl-5">{children}</CollapsibleContent>
  </Collapsible>
)
