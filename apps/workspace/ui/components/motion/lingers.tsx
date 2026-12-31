'use client'

import { useLayoutEffect, useRef, type ComponentProps, type JSX, type RefObject } from 'react'
import { fadeOutTakenAway, lastSightOf } from './lingering'

/** A panel over a surface that fades where it stood once it is closed, `leaving` the way it came. */
export function Lingers({
  as: Frame = 'div',
  leaving,
  ref,
  ...panel
}: Omit<ComponentProps<'div'>, 'ref'> & { as?: 'div' | 'section'; leaving?: Keyframe; ref?: RefObject<HTMLElement | null> }): JSX.Element {
  const own = useRef<HTMLElement & HTMLDivElement>(null)
  const way = useRef(leaving)
  useLayoutEffect(() => {
    const shown = own.current
    const place = shown?.parentElement
    if (ref) ref.current = shown
    return () => {
      if (ref) ref.current = null
      if (!shown || !place) return
      const sight = lastSightOf(shown)
      queueMicrotask(() => {
        if (!shown.isConnected) fadeOutTakenAway(sight, place, way.current)
      })
    }
  }, [ref])
  return <Frame ref={own} {...panel} />
}
