'use client'

import { useLayoutEffect, useState, type RefObject } from 'react'
import { PHONE_QUERY } from '@/hooks/use-is-mobile'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useCoarsePointer } from '../../hooks/use-coarse-pointer'
import { startingWidthOf, viewDeviceOf, viewWidthOf, type ViewLayout, type ViewPlacement, type ViewWidth } from './view-layout'

export function useViewLayout(root: RefObject<HTMLElement | null>, placement: ViewPlacement): ViewLayout {
  const device = viewDeviceOf({ phone: useMediaQuery(PHONE_QUERY), coarse: useCoarsePointer() })
  const [measured, setMeasured] = useState<ViewWidth | null>(null)

  useLayoutEffect(() => {
    const element = root.current
    if (!element) return
    const measure = () => {
      if (element.clientWidth > 0) setMeasured(viewWidthOf(element.clientWidth))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [root])

  return { placement, device, width: measured ?? startingWidthOf(placement, device) }
}
