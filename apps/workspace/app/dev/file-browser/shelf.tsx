'use client'

import type { ComponentProps, JSX, ReactNode } from 'react'
import { SectionPlaceLine, SectionPlaceScope, useSectionPlace } from '@/components/shell/section-place'
import { SectionToolRowScope } from '@/components/shell/section-tool-row'
import { FileBrowserPane } from '@/features/documents/components/file-browser-pane'

/** What a shelf's head holds for its pane: the open level's tools and the line that says where the reader stands. */
export function Shelf({ children }: { children: ReactNode }): JSX.Element {
  return (
    <SectionPlaceScope root="Dokumente">
      <SectionToolRowScope enabled>{children}</SectionToolRowScope>
    </SectionPlaceScope>
  )
}

export function PlaceLine(): JSX.Element | null {
  const place = useSectionPlace()
  if (!place) return null
  return (
    <div className="px-4">
      <SectionPlaceLine place={place} />
    </div>
  )
}

export function ShelfPane(props: ComponentProps<typeof FileBrowserPane>): JSX.Element {
  return (
    <Shelf>
      <PlaceLine />
      <FileBrowserPane {...props} />
    </Shelf>
  )
}
