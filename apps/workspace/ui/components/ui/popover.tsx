'use client'

import * as React from 'react'
import * as PopoverPrimitive from '@radix-ui/react-popover'

import { cn } from '@/lib/utils'
import { useOverlayLayer } from '@/components/ui/overlay-layer'
import { OVERLAY_MOTION } from '@/components/ui/overlay-motion'
import { phoneSheet } from '@/components/ui/phone-sheet'

const Popover = PopoverPrimitive.Root

const PopoverTrigger = PopoverPrimitive.Trigger

const PopoverAnchor = PopoverPrimitive.Anchor

const PopoverContent = React.forwardRef<
  React.ElementRef<typeof PopoverPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Content> & {
    /** Stays beside its anchor on a phone: it completes a field being typed in, or explains a mark on the page. */
    anchoredOnPhone?: boolean
  }
>(({ className, align = 'center', sideOffset = 4, collisionPadding = 8, anchoredOnPhone = false, onTouchStart, onInteractOutside, ...props }, ref) => {
  const layer = useOverlayLayer(ref, onInteractOutside)
  return (
  <>
  {!anchoredOnPhone && (
    <PopoverPrimitive.Portal>
      <div aria-hidden data-slot="popover-backdrop" className="pointer-events-auto fixed inset-0 z-50 hidden phone:block" />
    </PopoverPrimitive.Portal>
  )}
  <PopoverPrimitive.Portal>
    <PopoverPrimitive.Content
      {...layer}
      data-slot="popover-content"
      {...(anchoredOnPhone ? { onTouchStart } : phoneSheet(onTouchStart))}
      align={align}
      sideOffset={sideOffset}
      collisionPadding={collisionPadding}
      className={cn(
        'bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 z-50 w-72 max-w-(--radix-popover-content-available-width) origin-(--radix-popover-content-transform-origin) rounded-overlay p-4 shadow-md '
        + OVERLAY_MOTION,
        className
      )}
      {...props}
    />
  </PopoverPrimitive.Portal>
  </>
  )
})
PopoverContent.displayName = PopoverPrimitive.Content.displayName

export { Popover, PopoverTrigger, PopoverContent, PopoverAnchor }
