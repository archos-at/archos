'use client'

import { useState, type FC, type ReactNode } from 'react'
import { WhileOpen } from '@/components/ui/while-open'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { cn } from '@/lib/utils'
import type { PagePlace } from '../lib/page-place'
import type { PageRegion } from '@/shared/page-region'
import { PagePlaceDialog } from './page-place-dialog'
import { PageRegionThumbnail, type DrawnFrame } from './page-region-thumbnail'
import { useOpenPlace } from './use-open-place'

export interface PagePlaceButtonProps {
  place: PagePlace
  label: string
  color?: string
  thumbnailWidth?: number
  thumbnailMaxHeight?: number
  marks?: readonly PageRegion[]
  overlay?: (frame: DrawnFrame) => ReactNode
  pageOverlay?: ReactNode
  zoomToRegion?: boolean
  children?: ReactNode
  className?: string
  eager?: boolean
}

export const PagePlaceButton: FC<PagePlaceButtonProps> = ({
  place,
  label,
  color,
  thumbnailWidth,
  thumbnailMaxHeight,
  marks,
  overlay,
  pageOverlay,
  zoomToRegion,
  children,
  className,
  eager,
}) => {
  const { open, dialogOpen, setDialogOpen } = useOpenPlace(place, { drawsOwn: Boolean(marks || pageOverlay) })
  const [imageUrl, setImageUrl] = useState<string | null>(null)
  const [denied, setDenied] = useState(false)

  return (
    <>
      <button
        type="button"
        data-testid="page-place-button"
        aria-label={label}
        disabled={denied}
        onClick={open}
        className={cn(
          'group/place flex min-w-0 flex-col gap-1.5 rounded-surface p-1 text-left transition-colors duration-quick ease-out',
          'hover:bg-hover disabled:cursor-default disabled:hover:bg-transparent',
          FOCUS_RING,
          className
        )}
      >
        <PageRegionThumbnail
          place={place}
          color={color}
          width={thumbnailWidth}
          maxHeight={thumbnailMaxHeight}
          clip={marks ? false : undefined}
          marks={marks}
          overlay={overlay}
          lazy={!eager}
          label={label}
          onDrawn={({ image }) => setImageUrl(image?.url ?? null)}
          onDenied={() => setDenied(true)}
        />
        {children}
      </button>
      <WhileOpen value={dialogOpen}>
        {(_, open) => (
          <PagePlaceDialog
            place={place}
            open={open}
            onOpenChange={setDialogOpen}
            color={color}
            imageUrl={imageUrl}
            regions={marks}
            zoomToRegion={zoomToRegion}
            overlay={pageOverlay}
          />
        )}
      </WhileOpen>
    </>
  )
}
