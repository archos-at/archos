'use client'

import { type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'
import { FileTileFooter, FileTileMedia, TileShell } from './file-tile'
import { RovingFocusContext, useRovingArea } from '../hooks/use-roving-focus'

/** A folder's name is one line, so its tile is never narrower than 240px: 196px cut half a name, and a phone's two 164px columns cut „Brandschutz“. */
export const FOLDER_GRID = '[grid-template-columns:repeat(auto-fill,minmax(240px,1fr))] md:[grid-template-columns:repeat(auto-fill,minmax(240px,1fr))] phone:gap-y-0'

export function FileGrid({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'grid items-stretch gap-3 gap-y-2.5 -mx-1.5 [grid-template-columns:repeat(auto-fill,minmax(150px,1fr))] md:[grid-template-columns:repeat(auto-fill,minmax(196px,1fr))]',
        className
      )}
    >
      {children}
    </div>
  )
}

export function RovingGrid({ children, className }: { children: ReactNode; className?: string }) {
  const area = useRovingArea<HTMLDivElement>('grid')
  return (
    <RovingFocusContext.Provider value={area.store}>
      <div ref={area.ref} onKeyDown={area.onKeyDown} className={className} data-testid="roving-grid">
        {children}
      </div>
    </RovingFocusContext.Provider>
  )
}

export function FileCardSkeleton() {
  return (
    <TileShell interactive={false} data-testid="file-card-skeleton">
      <FileTileMedia className="h-[124px]">
        <Skeleton className="absolute inset-0 h-full w-full rounded-none" />
      </FileTileMedia>
      <div className="flex h-[30px] items-center pt-2.5">
        <Skeleton className="h-3.5 w-3/4" />
      </div>
      <FileTileFooter className="h-[18px] pt-0.5">
        <Skeleton className="h-3 w-24" />
      </FileTileFooter>
    </TileShell>
  )
}
