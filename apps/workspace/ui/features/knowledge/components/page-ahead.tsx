'use client'

import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { PLACEHOLDER_PAGE_ASPECT } from './pdf-document-view-helpers'
import { PageSheet } from './pdf-viewer-atoms'

interface PageAheadProps {
  isHere?: boolean
  bleed?: boolean
  children?: ReactNode
}

/** The blank sheet that stands where a page is about to appear, and fades once the page is there. */
export function PageAhead({ isHere = false, bleed = false, children }: PageAheadProps) {
  return (
    <div
      aria-hidden={isHere || undefined}
      data-page-ahead=""
      className={cn(
        'duration-base pointer-events-none absolute inset-0 overflow-hidden px-6 pt-4 transition-opacity ease-out motion-reduce:transition-none',
        bleed && 'phone:px-2 phone:pt-2',
        isHere && 'opacity-0'
      )}
    >
      <PageSheet
        data-testid={isHere ? undefined : 'pdf-page-placeholder'}
        className="flex w-full justify-center pt-16"
        style={{ aspectRatio: `1 / ${PLACEHOLDER_PAGE_ASPECT}` }}
      >
        {children}
      </PageSheet>
    </div>
  )
}
