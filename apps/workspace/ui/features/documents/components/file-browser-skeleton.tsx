'use client'

import type { JSX } from 'react'
import { motionEntrance, TAKES_OVER_FROM } from '@/components/motion'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { FileGrid, FileCardSkeleton, FOLDER_GRID } from './file-grid'
import { FileListSkeleton } from './file-list-view'
import { FolderCardSkeleton } from './folder-navigation'

export const CONTENT_MAX = 'listing-container md:px-8'

export const levelTransition = (direction: number, distance: number) =>
  direction === 0
    ? ({ initial: false } as const)
    : ({ initial: { opacity: TAKES_OVER_FROM, x: direction * distance }, animate: { opacity: 1, x: 0 }, transition: motionEntrance } as const)

export function FileBrowserSkeleton({
  view = 'cards',
  withFolders = false,
}: {
  view?: 'cards' | 'list'
  withFolders?: boolean
}): JSX.Element {
  const folderCount = withFolders ? 3 : 0
  return (
    <div className="flex h-full flex-col" data-testid="file-browser-skeleton">
      {/* No path row: at the root its tools stand beside the tabs (or in a phone's ⋯), so a placeholder row was a promise
          of a row that never arrives. */}
      {view === 'list' ? (
        <div className={CONTENT_MAX}>
          <FileListSkeleton rows={6} folders={folderCount} />
        </div>
      ) : (
        <div className={`${CONTENT_MAX} px-4 pb-4 pt-6`}>
          {folderCount > 0 && (
            <>
              <Skeleton className="mb-1.5 h-4 w-16" />
              <FileGrid className={FOLDER_GRID}>
                {Array.from({ length: folderCount }).map((_, index) => (
                  <FolderCardSkeleton key={index} />
                ))}
              </FileGrid>
            </>
          )}
          <Skeleton className={cn('mb-1.5 h-4 w-36', folderCount > 0 && 'mt-8')} />
          <FileGrid>
            {Array.from({ length: 6 }).map((_, index) => (
              <FileCardSkeleton key={index} />
            ))}
          </FileGrid>
        </div>
      )}
    </div>
  )
}
