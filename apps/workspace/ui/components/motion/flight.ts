'use client'

import { useLayoutEffect, type RefObject } from 'react'
import { asWebAnimation, motionInstant, motionTravel, useMotionToken } from './index'

const GONE: Keyframe = { visibility: 'hidden' }

const textStart = (element: Element): { x: number; y: number } => {
  const { left, top } = element.getBoundingClientRect()
  const { paddingLeft, paddingTop } = getComputedStyle(element)
  return { x: left + (Number.parseFloat(paddingLeft) || 0), y: top + (Number.parseFloat(paddingTop) || 0) }
}

const inView = ({ top, bottom }: DOMRect, above: number): boolean => top >= 0 && bottom <= above

/** What a person wrote in one place and finds again in another is carried there, over everything between the two. */
export function useFlightFrom(targetRef: RefObject<HTMLElement | null>, origin: string | null): void {
  const transition = useMotionToken(motionTravel)
  useLayoutEffect(() => {
    const target = targetRef.current
    const from = origin === null ? null : document.querySelector(origin)
    if (!target || !from || transition === motionInstant || typeof target.animate !== 'function') return
    const landing = target.getBoundingClientRect()
    if (!inView(landing, from.getBoundingClientRect().top)) return

    const start = textStart(from)
    const end = textStart(target)
    const carried = target.cloneNode(true) as HTMLElement
    carried.setAttribute('aria-hidden', 'true')
    Object.assign(carried.style, {
      position: 'fixed',
      left: `${landing.left}px`,
      top: `${landing.top}px`,
      width: `${landing.width}px`,
      maxWidth: 'none',
      margin: '0',
      zIndex: '50',
      pointerEvents: 'none',
    })
    document.body.append(carried)

    const timing = asWebAnimation(transition)
    const flight = carried.animate([{ transform: `translate(${start.x - end.x}px, ${start.y - end.y}px)` }, { transform: 'none' }], timing)
    const hidden = [target.animate([GONE, GONE], timing), from.animate([GONE, GONE], timing)]
    flight.onfinish = () => carried.remove()
    return () => {
      flight.cancel()
      for (const animation of hidden) animation.cancel()
      carried.remove()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- it is carried once, as it arrives
  }, [])
}
