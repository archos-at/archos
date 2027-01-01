import { useLayoutEffect, useRef, type RefObject } from 'react'
import { asWebAnimation, motionBase, prefersReducedMotion, TAKES_OVER_FROM } from '@/components/motion'
import { useHeightGlide } from '@/components/motion/height-glide'

const TRAVEL_PX = 14

/** Another story comes from where it lies in the building: a higher one from above. All of them (null), and words in place of a drawing, only fade. */
export function useStoryTurn(story: number | null, isDrawn = true): { frame: RefObject<HTMLDivElement | null>; drawing: RefObject<HTMLDivElement | null> } {
  const frame = useRef<HTMLDivElement>(null)
  const drawing = useRef<HTMLDivElement>(null)
  const last = useRef(story)
  useHeightGlide(frame, story)
  useLayoutEffect(() => {
    const before = last.current
    last.current = story
    if (before === story || prefersReducedMotion()) return
    const from = before === null || story === null || !isDrawn ? 0 : story > before ? -TRAVEL_PX : TRAVEL_PX
    drawing.current?.animate?.([{ opacity: TAKES_OVER_FROM, translate: `0 ${from}px` }, {}], asWebAnimation(motionBase))
  }, [story, isDrawn])
  return { frame, drawing }
}
