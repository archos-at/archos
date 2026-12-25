'use client'

import { useCallback, useEffect, useState, type RefCallback } from 'react'

/** A page that shows its skeleton first has not drawn this place yet when the router looks for it, and stays at the top. */
export function useArrival<E extends Element>(id: string): RefCallback<E> {
  return useCallback(
    (place: E | null) => {
      if (place && window.location.hash === `#${id}`) place.scrollIntoView()
    },
    [id]
  )
}

type SameDocumentNavigation = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>

const navigationOf = (): SameDocumentNavigation | undefined => (window as { navigation?: SameDocumentNavigation }).navigation

/** Folded until opened, or until a link leads here: also a link on this page, which the router follows without a hashchange. */
export function useOpenedByArrival(...ids: string[]): readonly [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(false)
  const anchors = ids.join(' ')
  useEffect(() => {
    const arrived = (): void => {
      if (anchors.split(' ').some((id) => window.location.hash === `#${id}`)) setOpen(true)
    }
    arrived()
    const navigation = navigationOf()
    window.addEventListener('hashchange', arrived)
    navigation?.addEventListener('currententrychange', arrived)
    return () => {
      window.removeEventListener('hashchange', arrived)
      navigation?.removeEventListener('currententrychange', arrived)
    }
  }, [anchors])
  return [open, setOpen] as const
}
