import type { JSX } from 'react'
import { SECTION_CONTENT_WIDTH, SECTION_HEADER_CLASS } from '@/components/shell/section-layout'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

export function HeadTitleSkeleton({ crumb = true, subtitle = false }: { crumb?: boolean; subtitle?: boolean }): JSX.Element {
  return (
    <div className="max-md:hidden">
      {crumb && <Skeleton className="mb-1 h-4 w-32" />}
      <Skeleton className="h-7 w-48" />
      {subtitle && <Skeleton className="mt-1 h-5 w-96 max-w-full" />}
    </div>
  )
}

/** Holds what a `ShelfHead` holds: title, tool row and any tabs. Without tabs, a phone's head is the bare rule. */
export function ShelfHeadSkeleton({ places = true }: { places?: boolean }): JSX.Element {
  return (
    <div className={cn(SECTION_HEADER_CLASS, SECTION_CONTENT_WIDTH)} data-testid="shelf-head-loading">
      <HeadTitleSkeleton />
      <div className="mt-6 flex h-9 items-center phone:hidden">
        <Skeleton className="h-8 w-full max-w-xl" />
      </div>
      {places && (
        <>
          <div className="-mb-4 mt-4 flex h-10 items-center gap-4 max-md:mt-0 phone:mb-0 phone:h-11" data-testid="shelf-head-places-loading">
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 w-36" />
          </div>
          <Skeleton className="mt-3 hidden h-11 phone:block" />
        </>
      )}
    </div>
  )
}
