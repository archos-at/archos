import { useLayoutEffect, useRef, type RefObject } from 'react'
import { asWebAnimation, motionBase, motionQuick, prefersReducedMotion, TAKES_OVER_FROM } from '@/components/motion'
import { useHeightGlide } from '@/components/motion/height-glide'

const TRAVEL_PX = 14

/** The drawing a person leaves fades where it stood, so its place is never empty. */
function fadeOutBehind(frame: HTMLElement | null, drawing: HTMLElement | null): void {
  if (!frame || !drawing?.animate || prefersReducedMotion()) return
  const ghost = drawing.cloneNode(true) as HTMLElement
  ghost.inert = true
  ghost.setAttribute('aria-hidden', 'true')
  for (const named of ghost.querySelectorAll('[data-testid]')) named.removeAttribute('data-testid')
  ghost.removeAttribute('data-testid')
  ghost.className = 'pointer-events-none absolute inset-x-0 top-0'
  frame.append(ghost)
  void ghost.animate([{ opacity: TAKES_OVER_FROM }, { opacity: 0 }], asWebAnimation(motionQuick)).finished.then(
    () => ghost.remove(),
    () => ghost.remove()
  )
}

/** Another story comes from where it lies in the building: a higher one from above. All of them (null), and words in place of a drawing, only fade. */
export function useStoryTurn(story: number | null, isDrawn = true): { frame: RefObject<HTMLDivElement | null>; drawing: RefObject<HTMLDivElement | null>; leave: () => void } {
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
  return { frame, drawing, leave: () => fadeOutBehind(frame.current, drawing.current) }
}
