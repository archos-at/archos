'use client'

import type { JSX } from 'react'

import { Kbd } from '@/components/ui/kbd'
import { cn } from '@/lib/utils'
import { useShellOverlays } from './shell-overlays'

/** The second key of a jump, on the row it leads to, while the first one waits for it. */
export function RailKeyHint({ shortcutKey, className }: { shortcutKey: string; className?: string }): JSX.Element | null {
  const shown = useShellOverlays((state) => state.jumpHints)
  if (!shown) return null
  return (
    <span
      aria-hidden
      data-slot="rail-key-hint"
      className={cn(
        'absolute inset-y-0 right-2 my-auto flex h-6 items-center group-data-[collapsible=icon]:inset-0 group-data-[collapsible=icon]:h-auto group-data-[collapsible=icon]:justify-center',
        className
      )}
    >
      <Kbd>{shortcutKey.toUpperCase()}</Kbd>
    </span>
  )
}
