'use client'

import { useCallback, useEffect, useLayoutEffect, useState, type RefCallback } from 'react'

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
  const [arrival, setArrival] = useState<{ readonly at: string } | null>(null)
  const anchors = ids.join(' ')
  useEffect(() => {
    const arrived = (): void => {
      const id = anchors.split(' ').find((one) => window.location.hash === `#${one}`)
      if (id === undefined) return
      setOpen(true)
      setArrival({ at: id })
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
  useLayoutEffect(() => (arrival ? intoViewOnceOpened(arrival.at) : undefined), [arrival])
  return [open, setOpen] as const
}

const UNFOLDING = 'collapsible-open'
const UNFOLDED_WITHIN_MS = 1000

function intoViewOnceOpened(id: string): () => void {
  const intoView = (): void => document.getElementById(id)?.scrollIntoView()
  const unfolded = (event: AnimationEvent): void => {
    if (event.animationName !== UNFOLDING) return
    intoView()
    document.removeEventListener('animationend', unfolded)
  }
  intoView()
  document.addEventListener('animationend', unfolded)
  const giveUp = window.setTimeout(() => document.removeEventListener('animationend', unfolded), UNFOLDED_WITHIN_MS)
  return () => {
    window.clearTimeout(giveUp)
    document.removeEventListener('animationend', unfolded)
  }
}
