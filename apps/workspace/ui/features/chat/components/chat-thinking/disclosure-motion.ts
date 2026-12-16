import type { Variants } from 'motion/react'
import { motionBase, motionInstant, motionQuickExit } from '@/components/motion'

export const contentVariants: Variants = {
  hidden: { opacity: 0 },
  shown: (reducedMotion: boolean) => ({
    opacity: 1,
    height: 'auto',
    transition: reducedMotion ? motionInstant : motionBase,
  }),
  leave: (reducedMotion: boolean) => ({
    opacity: 0,
    height: 0,
    transition: reducedMotion ? motionInstant : motionQuickExit,
  }),
}
