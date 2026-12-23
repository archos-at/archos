'use client'

import type { JSX, ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'

/** What only a few people need, one press away. */
export const MoreInPlace = ({
  label,
  'data-attr': dataAttr,
  open,
  onOpenChange,
  children,
}: {
  label: string
  'data-attr': string
  open?: boolean
  onOpenChange?: (open: boolean) => void
  children: ReactNode
}): JSX.Element => (
  <Collapsible open={open} onOpenChange={onOpenChange} className="group/more flex min-w-0 flex-col">
    <CollapsibleTrigger asChild>
      <Button type="button" variant="ghost" size="sm" className="text-muted-foreground -ml-2 self-start px-2" data-attr={dataAttr}>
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
