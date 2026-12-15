'use client'

import { useCallback, useState } from 'react'
import type { BimViewerElement } from '../lib/model-index'
import type { ModelViewport } from '../hooks/use-model-viewport'

export interface ModelSearchState {
  open: boolean
  show: () => void
  close: () => void
  pick: (element: BimViewerElement) => void
  isolate: (expressIds: readonly number[]) => void
}

/** The search's open state and what a pick does: select the element on its storey and bring it into view. */
export function useModelSearch(
  viewport: Pick<ModelViewport, 'focus' | 'fit'> & { visibility: Pick<ModelViewport['visibility'], 'isolate'> },
  select: (element: BimViewerElement) => void,
  focusViewport: () => void
): ModelSearchState {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => {
    setOpen(false)
    focusViewport()
  }, [focusViewport])
  const pick = useCallback(
    (element: BimViewerElement) => {
      select(element)
      viewport.focus()
      close()
    },
    [select, viewport, close]
  )
  const isolate = useCallback(
    (expressIds: readonly number[]) => {
      viewport.visibility.isolate(expressIds)
      viewport.fit()
      close()
    },
    [viewport, close]
  )
  return { open, show: useCallback(() => setOpen(true), []), close, pick, isolate }
}
