'use client'

import { useCallback, type RefCallback } from 'react'

/** A page that shows its skeleton first has not drawn this place yet when the router looks for it, and stays at the top. */
export function useArrival<E extends Element>(id: string): RefCallback<E> {
  return useCallback(
    (place: E | null) => {
      if (place && window.location.hash === `#${id}`) place.scrollIntoView()
    },
    [id]
  )
}
