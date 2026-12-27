import type { Variants } from 'motion/react'
import { motionInstant, motionQuickExit } from '@/components/motion'
import { morphContentFrom, morphContentTo, morphContentTransition } from '@/components/motion/morph'

/** Opening, the content comes into focus as the box grows (`useMorph`);
 *  closing, it folds away. */
export const contentVariants: Variants = {
  hidden: morphContentFrom,
  shown: (reducedMotion: boolean) => ({
    ...morphContentTo,
    height: 'auto',
    transition: reducedMotion ? motionInstant : morphContentTransition,
  }),
  leave: (reducedMotion: boolean) => ({
    opacity: 0,
    height: 0,
    transition: reducedMotion ? motionInstant : motionQuickExit,
  }),
}
