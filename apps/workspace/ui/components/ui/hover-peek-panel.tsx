'use client'

import type { FC, ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { useBackCloses } from '@/hooks/use-back-closes'
import type { HoverPopover } from '@/hooks/use-hover-popover'

const VIEWPORT_GUTTER_PX = 12

export const HoverPeekPanel: FC<{
  peek: HoverPopover
  className?: string
  align?: 'start' | 'center' | 'end'
  sheetOnPhone?: boolean
  children: ReactNode
}> = ({ peek, className, align = 'start', sheetOnPhone = false, children }) => {
  useBackCloses(peek.open, () => peek.onOpenChange(false))
  if (!peek.engaged) return null
  return (
    <Popover open={peek.open} onOpenChange={peek.onOpenChange}>
      <PopoverAnchor virtualRef={peek.anchorRef} />
      <PopoverContent
        anchoredOnPhone={!sheetOnPhone}
        align={align}
        collisionPadding={VIEWPORT_GUTTER_PX}
        className={cn(
          'max-h-(--radix-popover-content-available-height) max-w-[calc(100vw-24px)] overflow-x-hidden overflow-y-auto overscroll-contain',
          className,
          peek.skipExit && 'data-[state=closed]:animate-none!'
        )}
        {...peek.contentProps}
      >
        {children}
      </PopoverContent>
    </Popover>
  )
}
