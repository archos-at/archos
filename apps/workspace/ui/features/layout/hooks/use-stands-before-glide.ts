'use client'

import { useLayoutEffect, type RefObject } from 'react'

/** A card that glides to a new height measures it at once, so what is opening or closing inside it has to stand there already. Call before the glide. */
export function useStandsBeforeGlide(cardRef: RefObject<HTMLElement | null>, glideKey: string): void {
  useLayoutEffect(() => {
    const card = cardRef.current
    for (const animation of card?.getAnimations?.({ subtree: true }) ?? []) {
      const fromStylesheet = 'animationName' in animation || 'transitionProperty' in animation
      const effect = animation.effect as KeyframeEffect | null
      if (fromStylesheet || effect?.target === card || effect?.getComputedTiming().endTime === Infinity) continue
      animation.finish()
    }
  }, [glideKey, cardRef])
}
