'use client'

import { useContext, useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { PresenceContext, usePresence, type Transition } from 'motion/react'
import { asWebAnimation, motionInstant, useMotionToken } from './index'

export interface PresenceFrames {
  read: (element: HTMLElement) => Keyframe
  open: (element: HTMLElement) => Keyframe
  closed: (element: HTMLElement) => Keyframe
  throughout?: Keyframe
}

/** Plays a child of `AnimatePresence` in and out, turning it round where it stands; what came with its surroundings does not play in. */
export function usePresenceAnimation(
  elementRef: RefObject<HTMLElement | null>,
  frames: PresenceFrames,
  entrance: Transition,
  departure: Transition
): boolean {
  const [present, safeToRemove] = usePresence()
  const cameWithItsSurroundings = useContext(PresenceContext)?.initial === false
  const enter = useMotionToken(entrance)
  const exit = useMotionToken(departure)
  const running = useRef<Animation | null>(null)
  const played = useRef<boolean | null>(cameWithItsSurroundings ? true : null)
  const latest = useRef({ frames, enter, exit, leave: safeToRemove })
  useLayoutEffect(() => {
    latest.current = { frames, enter, exit, leave: safeToRemove }
  })

  useLayoutEffect(() => {
    const element = elementRef.current
    const { frames: at, enter: coming, exit: going } = latest.current
    const token = present ? coming : going
    if (played.current === present) return
    played.current = present
    if (!element || typeof element.animate !== 'function' || token === motionInstant) {
      running.current?.cancel()
      running.current = null
      return
    }

    const interrupted = running.current?.playState === 'running' ? at.read(element) : null
    running.current?.cancel()
    const [from, to] = present ? [at.closed(element), at.open(element)] : [at.open(element), at.closed(element)]
    const animation = element.animate(
      [
        { ...from, ...interrupted, ...at.throughout },
        { ...to, ...at.throughout },
      ],
      { ...asWebAnimation(token), fill: present ? 'none' : 'forwards' }
    )
    running.current = animation
    if (!present) animation.onfinish = () => latest.current.leave?.()
  }, [present, elementRef])

  useEffect(() => {
    if (!present && !running.current) safeToRemove?.()
  }, [present, safeToRemove])

  return present
}
