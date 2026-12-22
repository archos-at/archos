'use client'

import type { ComponentProps, JSX } from 'react'
import type { DesignJson } from '@/adapters/api/design-systems-client'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { DesignSystemSamplePage } from './design-system-sample-page'
import { DesignSystemSampleSlide } from './design-system-sample-slide'
import { DesignSystemSampleTable } from './design-system-sample-table'

const SPREAD = 'grid gap-4 @min-[34rem]/look:grid-cols-[304fr_312fr] @min-[34rem]/look:gap-6'

/** The office's documents lying on the desk: what a look is judged by, wherever one is shown. */
export function LookStage({
  design,
  stacked = false,
  className,
  ...props
}: {
  design: DesignJson | null
  /** Beside a form: the page with the slide under it, and on a phone the page alone. */
  stacked?: boolean
} & ComponentProps<'div'>): JSX.Element {
  return (
    <div data-testid="look-stage" className={cn('bg-desk rounded-surface p-4 @container/look sm:p-6', className)} {...props}>
      {stacked && design ? (
        <div className="flex flex-col gap-4">
          <DesignSystemSamplePage design={design} />
          <DesignSystemSampleSlide design={design} className="max-lg:hidden" />
        </div>
      ) : (
        <LookSpread design={design} />
      )}
    </div>
  )
}

export function LookSpread({ design }: { design: DesignJson | null }): JSX.Element {
  if (!design) {
    return (
      <div className={SPREAD} aria-busy>
        <Skeleton className="bg-sheet aspect-[210/297] w-full" />
        <div className="flex flex-col gap-4 @min-[34rem]/look:gap-6">
          <Skeleton className="bg-sheet aspect-video w-full" />
          <Skeleton className="bg-sheet w-full flex-1 @max-[34rem]/look:hidden" />
        </div>
      </div>
    )
  }
  return (
    <div className={SPREAD}>
      <DesignSystemSamplePage design={design} />
      <div className="flex min-w-0 flex-col gap-4 @min-[34rem]/look:gap-6">
        <DesignSystemSampleSlide design={design} />
        <DesignSystemSampleTable design={design} className="min-h-0 flex-1 @max-[34rem]/look:hidden" />
      </div>
    </div>
  )
}
