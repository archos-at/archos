import { useLayoutEffect, useRef, type RefObject } from 'react'
import { scrollerOf } from '@/components/motion/scroller-of'

/** What a person just pressed stays under the finger while the picture above it grows or shrinks. */
export function useHeldInPlace(held: RefObject<HTMLElement | null>, risen: number): { hold: (until: number) => void } {
  const from = useRef<{ top: number; until: number; scroller: HTMLElement } | null>(null)
  useLayoutEffect(() => {
    if (!held.current || !from.current) return
    const { top, until, scroller } = from.current
    scroller.scrollTop += held.current.getBoundingClientRect().top - top
    if (risen === until) from.current = null
  }, [held, risen])
  return {
    hold: (until) => {
      const scroller = held.current && scrollerOf(held.current)
      if (held.current && scroller) from.current = { top: held.current.getBoundingClientRect().top, until, scroller }
    },
  }
}
