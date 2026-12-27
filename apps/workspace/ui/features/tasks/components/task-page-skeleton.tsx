import type { JSX } from 'react'
import { Skeleton } from '@/components/ui/skeleton'

export function TaskPageSkeleton(): JSX.Element {
  return (
    <div className="listing-container flex flex-col gap-6 px-4 pb-8 pt-4 md:px-8 [&>*]:max-w-4xl" aria-hidden data-testid="task-page-loading">
      <Skeleton className="h-6 w-2/5" />
      <Skeleton className="h-4 w-3/5" />
      <Skeleton className="h-32 w-full" />
    </div>
  )
}
