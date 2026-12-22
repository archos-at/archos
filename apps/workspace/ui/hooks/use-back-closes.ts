'use client'

import { useEffect, useEffectEvent } from 'react'
import { useIsMobile } from '@/hooks/use-is-mobile'
import { openLayer } from '@/shared/navigation/layer-steps'

/** On a phone, Back closes this layer instead of leaving the page under it. `close` answers false when it kept the layer open to ask first. `page` names the page under a layer that outlives it. */
export function useBackCloses(open: boolean, close: () => boolean | void, page?: string): void {
  const covers = useIsMobile() && open
  const onBack = useEffectEvent((): boolean => close() !== false)
  useEffect(() => (covers ? openLayer(() => onBack()) : undefined), [covers, page])
}
