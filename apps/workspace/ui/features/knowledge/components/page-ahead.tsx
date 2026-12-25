'use client'

import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { useCarriedPage, type LingeringPage } from '../hooks/use-lingering-page'
import { PLACEHOLDER_PAGE_ASPECT } from './pdf-document-view-helpers'
import { PageSheet } from './pdf-viewer-atoms'

const FADES = 'duration-base pointer-events-none absolute inset-0 transition-opacity ease-out motion-reduce:transition-none'

/** What stands where a page is about to: the page that was seen here before, or else a sheet nothing is written on yet. */
export function PageStand({ before, isHere, bleed = false, children }: { before: LingeringPage; isHere: boolean; bleed?: boolean; children?: ReactNode }) {
  if (before.lingers) return <div ref={before.hold} aria-hidden data-testid="pdf-page-before" className={cn(FADES, isHere && 'opacity-0')} />
  return (
    <div aria-hidden={isHere || undefined} data-page-ahead="" className={cn(FADES, 'overflow-hidden px-3 pt-4', bleed && 'phone:px-1 phone:pt-2', isHere && 'opacity-0')}>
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

/** The same stand while the file itself is still on its way, before there is a document to view. */
export function PageAhead({ takesOver }: { takesOver: boolean }) {
  return <PageStand before={useCarriedPage({ takesOver })} isHere={false} />
}
