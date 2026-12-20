'use client'

import type { RefObject } from 'react'
import { useDocumentFrameWide } from '@/components/ui/document-frame'
import { PHONE_QUERY } from '@/hooks/use-is-mobile'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useCoarsePointer } from '../../hooks/use-coarse-pointer'
import { startingWidthOf, viewDeviceOf, type ViewLayout, type ViewPlacement } from './view-layout'

export function useViewLayout(root: RefObject<HTMLElement | null>, placement: ViewPlacement): ViewLayout {
  const device = viewDeviceOf({ phone: useMediaQuery(PHONE_QUERY), coarse: useCoarsePointer() })
  const wide = useDocumentFrameWide(root, startingWidthOf(placement, device) === 'wide')

  return { placement, device, width: wide ? 'wide' : 'narrow' }
}
