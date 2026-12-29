'use client'

import type { JSX, ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { ShellContent } from '@/components/shell/shell-content'
import { Skeleton } from '@/components/ui/skeleton'

/** One boundary serves every help route, so the shape follows the address it waits for. */
export function HelpSkeleton({ children }: { children?: ReactNode }): JSX.Element {
  const kind = usePathname()?.split('/')[3]
  const back = <Skeleton className="mb-1 h-4 w-28 max-md:hidden" />
  if (!kind) {
    return (
      <ShellContent aria-busy="true" data-titled-above="" data-testid="help-index-loading">
        {children}
        {back}
        <div className="mb-6 max-md:hidden">
          <Skeleton className="h-7 w-24" />
          <Skeleton className="mt-1 h-5 w-96 max-w-full" />
        </div>
        <div className="mb-6">
          <Skeleton className="h-9 max-w-xl phone:h-11" />
        </div>
        <div className="grid gap-4 @2xl/section:grid-cols-2">
          {[0, 1, 2, 3].map((card) => (
            <Skeleton key={card} className="rounded-surface h-72 phone:h-80" />
          ))}
        </div>
      </ShellContent>
    )
  }
  const feature = kind === 'features'
  return (
    <ShellContent aria-busy="true" data-testid="help-page-loading">
      {children}
      {back}
      <div className="max-w-2xl">
        {feature && <Skeleton className="mb-1 h-4 w-32" />}
        <Skeleton className="h-7 w-64 max-w-full phone:h-6" />
        <Skeleton className={feature ? 'mt-1 h-10' : 'mt-1 h-5 phone:h-10'} />
        {feature && <Skeleton className="mt-2 hidden h-11 w-28 phone:block" />}
        {[0, 1].map((section) => (
          <div key={section} className="mt-9">
            <Skeleton className="mb-3 h-6 w-32" />
            <Skeleton className="h-32" />
          </div>
        ))}
      </div>
    </ShellContent>
  )
}
