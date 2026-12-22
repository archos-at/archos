'use client'

import { useCallback, useEffect, useState, type RefObject } from 'react'

export interface ComposerContents {
  chatStarted: boolean
  message: string
  holdsMaterial: boolean
  saysSomething: boolean
}

/** An empty composer under a running chat has nothing to show: a phone gives its height to the answer. */
export const composerMayRest = ({ chatStarted, message, holdsMaterial, saysSomething }: ComposerContents): boolean =>
  chatStarted && message === '' && !holdsMaterial && !saysSomething

export function useComposerRest(
  cardRef: RefObject<HTMLElement | null>,
  contents: ComposerContents
): { resting: boolean; engage: () => void } {
  const [engaged, setEngaged] = useState(false)
  const engage = useCallback(() => setEngaged(true), [])

  useEffect(() => {
    if (!engaged) return
    // `click` and `pointercancel`, not `pointerdown`: a composer that shrank under the finger would move the link being pressed.
    const leave = (event: Event): void => {
      const card = cardRef.current
      const target = event.target
      if (!card || !(target instanceof Node) || card.contains(target)) return
      if (!card.closest('main')?.contains(target)) return
      if (card.contains(document.activeElement)) return
      setEngaged(false)
    }
    document.addEventListener('click', leave)
    document.addEventListener('pointercancel', leave)
    return () => {
      document.removeEventListener('click', leave)
      document.removeEventListener('pointercancel', leave)
    }
  }, [engaged, cardRef])

  return { resting: !engaged && composerMayRest(contents), engage }
}
