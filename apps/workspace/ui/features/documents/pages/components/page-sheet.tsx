'use client'

import { createContext, useContext, useState, type JSX, type ReactNode } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { PAGE_GUTTER } from '../lib/page-surface'

const BesidePageContext = createContext<HTMLElement | null>(null)

/** Where something may stand beside the sheet of the page, in the same scrolling view. */
export const useBesidePage = (): HTMLElement | null => useContext(BesidePageContext)

export function PageSheet({ children }: { children: ReactNode }): JSX.Element {
  const [beside, setBeside] = useState<HTMLElement | null>(null)
  return (
    <div className="flex min-h-full w-full justify-center gap-4">
      <article data-page-canvas className="@container/page bg-sheet rounded-surface mx-auto w-full max-w-[860px] min-w-0 pt-10 shadow-md phone:pt-3" data-testid="page-document">
        <BesidePageContext.Provider value={beside}>{children}</BesidePageContext.Provider>
      </article>
      <div ref={setBeside} className="contents" />
    </div>
  )
}

export const PageOutline = (): JSX.Element => (
  <div className={cn(PAGE_GUTTER, 'pb-24')} aria-busy>
    <div className="mb-1 h-6" data-testid="page-outline-head" />
    <div className="mb-1 h-8 pointer-coarse:h-11" data-testid="page-outline-icon" />
    <Skeleton className="h-9 w-2/3" />
    <div className="mt-6 space-y-4">
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-5/6" />
    </div>
  </div>
)
