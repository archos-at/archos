'use client'

import type { ReactNode } from 'react'
import { motion, type HTMLMotionProps, type Transition, type Variants } from 'motion/react'
import { prefersReducedMotion, usePrefersReducedMotion } from './reduced-motion'

type Bezier = [number, number, number, number]

const EASE_OUT: Bezier = [0.23, 1, 0.32, 1]

const EASE_ENTRANCE: Bezier = [0.16, 1, 0.3, 1]

const EASE_EXIT: Bezier = [0.23, 1, 0.32, 1]

const EASE_MOVE: Bezier = [0.77, 0, 0.175, 1]

/** Leaves at once, as an answer to a press, and lands long and soft. */
const EASE_TRAVEL: Bezier = [0.32, 0.72, 0, 1]

export interface SpringTransition {
  readonly type: 'spring'
  readonly stiffness: number
  readonly damping: number
  readonly mass: number
}

export const springPress: SpringTransition = {
  type: 'spring',
  stiffness: 600,
  damping: 38,
  mass: 0.6,
}

export const springSnap: SpringTransition = {
  type: 'spring',
  stiffness: 520,
  damping: 30,
  mass: 1,
}

export const springDrawer: SpringTransition = {
  type: 'spring',
  stiffness: 260,
  damping: 26,
  mass: 1,
}

export const springGlide: SpringTransition = {
  type: 'spring',
  stiffness: 260,
  damping: 29,
  mass: 1,
}

export const springSnapLinear =
  'linear(0, 0.0723, 0.237, 0.4331, 0.6213, 0.7801, 0.9009, 0.9837, 1.0336, 1.058, 1.0643, 1.0595, 1.0488, 1.0362, 1.0241, 1.0139, 1.0062, 1.001, 0.9978, 0.9963, 0.9959, 0.9962, 0.9969, 0.9977, 1)'

export const springSnapSettleSeconds = 0.44

export const springSnapLinearDuration = `${springSnapSettleSeconds * 1000}ms`

/** `springGlide` for the compositor, where a busy page cannot hold it up. */
export const springGlideOnCompositor: KeyframeAnimationOptions = {
  duration: 500,
  easing:
    'linear(0, 0.0639, 0.2016, 0.3593, 0.5088, 0.6372, 0.7408, 0.8205, 0.8796, 0.9219, 0.9513, 0.9711, 0.984, 0.9921, 0.9969, 0.9996, 1.0009, 1.0015, 1.0016, 1.0014, 1)',
}

export const motionSnap: Transition = { duration: 0.12, ease: EASE_OUT }

export const motionQuick: Transition = { duration: 0.18, ease: EASE_OUT }

export const motionBase: Transition = { duration: 0.24, ease: EASE_OUT }

export const motionEntrance: Transition = { duration: 0.24, ease: EASE_ENTRANCE }

export const motionQuickExit: Transition = { duration: 0.18, ease: EASE_EXIT }

export const motionSnapExit: Transition = { duration: 0.12, ease: EASE_EXIT }

export const motionDeliberate: Transition = { duration: 0.32, ease: EASE_OUT }

export const motionMove: Transition = { duration: 0.24, ease: EASE_MOVE }

export const motionDeliberateMove: Transition = { duration: 0.32, ease: EASE_MOVE }

/** The view itself moving over a sheet: it may have a whole plan to cross. */
export const motionTravel: Transition = { duration: 0.45, ease: EASE_TRAVEL }

export const motionInstant: Transition = { duration: 0, delay: 0 }

export function asWebAnimation(token: Transition): KeyframeAnimationOptions {
  const seconds = typeof token.duration === 'number' ? token.duration : 0
  const ease = Array.isArray(token.ease) && token.ease.length === 4 ? `cubic-bezier(${token.ease.join(', ')})` : 'ease-out'
  return { duration: seconds * 1000, easing: ease }
}

/** Where something starts that takes another's place: never from nothing, or an empty frame blinks between the two. */
export const TAKES_OVER_FROM = 0.4

export function fadeInPlace(element: HTMLElement): void {
  if (!prefersReducedMotion()) element.animate?.([{ opacity: TAKES_OVER_FROM }, {}], asWebAnimation(motionQuick))
}

export function useMotionToken<T extends Transition | SpringTransition>(
  token: T
): T | typeof motionInstant {
  return usePrefersReducedMotion() ? motionInstant : token
}

export const iconSwapTransition: Transition = { ...springSnap, opacity: motionQuick }

export const iconSwapExitTransition: Transition = motionQuickExit

export function useIconSwapTransition(): { enter: Transition; exit: Transition } {
  const enter = useMotionToken(iconSwapTransition)
  const exit = useMotionToken(iconSwapExitTransition)
  return { enter, exit }
}

export const motionDeliberateEntrance: Transition = { duration: 0.32, ease: EASE_ENTRANCE }

export const motionSheetEnter: Transition = motionDeliberateEntrance

export const motionSheetExit: Transition = { duration: 0.24, ease: EASE_EXIT }

export const motionPanelEnter: Transition = { duration: 0.32, ease: EASE_TRAVEL }

export const motionPanelExit: Transition = { duration: 0.24, ease: EASE_TRAVEL }

export const fadeRise: Variants = {
  hidden: { opacity: 0, y: 8 },
  visible: { opacity: 1, y: 0 },
}

export const staggerStepSeconds = 0.04

export const staggerMaxSteps = 5

interface FadeInProps extends HTMLMotionProps<'div'> {
  children?: ReactNode
  distance?: number
}

export const FadeIn = ({ children, distance = 8, ...props }: FadeInProps): ReactNode => (
  <motion.div
    initial={{ opacity: 0, y: distance }}
    animate={{ opacity: 1, y: 0 }}
    transition={motionEntrance}
    {...props}
  >
    {children}
  </motion.div>
)

export { motion, AnimatePresence, LayoutGroup } from 'motion/react'
export { prefersReducedMotion, scrollTravel, usePrefersReducedMotion } from './reduced-motion'
