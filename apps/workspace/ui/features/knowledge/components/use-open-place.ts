'use client'

import { useCallback, useState } from 'react'
import { showCitedInView } from '@/features/chat/lib/viewer-actions'
import { citedPlaceOf, type PagePlace } from '../lib/page-place'

export function useOpenPlace(
  place: PagePlace | null,
  { drawsOwn = false }: { drawsOwn?: boolean } = {}
): { open: () => void; dialogOpen: boolean; setDialogOpen: (open: boolean) => void } {
  const [dialogOpen, setDialogOpen] = useState(false)
  const open = useCallback(() => {
    const cited = place && !drawsOwn ? citedPlaceOf(place) : null
    if (!cited) {
      setDialogOpen(true)
      return
    }
    void showCitedInView(cited).then((shown) => {
      if (shown.outcome !== 'shown') setDialogOpen(true)
    })
  }, [place, drawsOwn])
  return { open, dialogOpen, setDialogOpen }
}
