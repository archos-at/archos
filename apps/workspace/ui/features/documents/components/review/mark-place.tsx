'use client'

import type { JSX } from 'react'
import { markRegion } from '@/lib/annotations/region'
import type { AnnotationView } from '@/lib/annotations/types'
import { PageRegionThumbnail, type PagePlace } from '@/features/knowledge'

export { markRegion }

export function MarkPlace({
  mark,
  documentName,
  label,
  maxHeight,
  className,
}: {
  mark: AnnotationView
  documentName: string
  label: string
  maxHeight: number
  className?: string
}): JSX.Element {
  const place: PagePlace = {
    document: { id: mark.documentId, name: documentName, shelf: 'stored' },
    page: mark.page,
    frame: 'page',
    region: markRegion(mark),
  }
  return <PageRegionThumbnail place={place} lazy={false} maxHeight={maxHeight} label={label} fallback="none" className={className} />
}
