import type { JSX } from 'react'
import { cn } from '@/lib/utils'

/** The room under the last row, as high as the selection bar and a phone's floating button. The bar takes its place, so
    the end of a list stays in view and still. */
export function ListingEndRoom({ taken }: { taken: boolean }): JSX.Element {
  return (
    <div
      aria-hidden
      data-testid="listing-end-room"
      className={cn('shrink-0', taken ? 'h-0 [transition:height_0s_500ms]' : 'h-17 phone:h-24')}
    />
  )
}
