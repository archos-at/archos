'use client'

import { useMemo, type FC, type ReactNode } from 'react'
import { PdfViewerDialog } from './pdf-viewer-dialog'
import type { PageRegion } from '@/shared/page-region'
import { draftPictureUrl, placeFileUrl, placeRegions, type PagePlace } from '../lib/page-place'

export interface PagePlaceDialogProps {
  place: PagePlace
  open: boolean
  onOpenChange: (open: boolean) => void
  color?: string
  imageUrl?: string | null
  regions?: readonly PageRegion[]
  zoomToRegion?: boolean
  overlay?: ReactNode
  returnFocusTo?: HTMLElement | null
}

export const PagePlaceDialog: FC<PagePlaceDialogProps> = ({
  place,
  open,
  onOpenChange,
  color,
  imageUrl,
  regions,
  zoomToRegion,
  overlay,
  returnFocusTo,
}) => {
  const picture = imageUrl ?? draftPictureUrl(place)
  const src = picture ?? placeFileUrl(place) ?? undefined
  const shown = useMemo(() => regions ?? placeRegions(place), [regions, place])
  return (
    <PdfViewerDialog
      open={open}
      onOpenChange={onOpenChange}
      fileName={place.document.name}
      title={place.document.title ?? place.document.name}
      src={src}
      page={place.page}
      isImage={Boolean(picture)}
      regions={shown}
      zoomToRegion={zoomToRegion}
      pageOverlay={overlay ? (page) => (page === place.page ? overlay : null) : undefined}
      highlightColor={color}
      returnFocusTo={returnFocusTo}
    />
  )
}
