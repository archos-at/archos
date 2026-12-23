import type { JSX, ReactNode } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { PAGE_GUTTER } from '../lib/page-surface'

export const PageSheet = ({ children }: { children: ReactNode }): JSX.Element => (
  <article data-page-canvas className="@container/page bg-sheet rounded-surface mx-auto min-h-full w-full max-w-[860px] pt-10 shadow-md" data-testid="page-document">
    {children}
  </article>
)

export const PageOutline = (): JSX.Element => (
  <div className={cn(PAGE_GUTTER, 'space-y-4 pb-24')} aria-busy>
    <Skeleton className="h-9 w-2/3" />
    <Skeleton className="h-4 w-full" />
    <Skeleton className="h-4 w-5/6" />
  </div>
)
