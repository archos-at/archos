import type { Transition } from 'motion/react'

export const ROLL_OFFSET = '100%'

export interface RollMotion {
  initial: { opacity: number; y: string | number }
  animate: { opacity: number; y: number; transition: Transition }
  exit: { opacity: number; y: string; transition: Transition }
}

export const cssEasing = (ease: Transition['ease']): string =>
  Array.isArray(ease) && ease.length === 4 && ease.every((n) => typeof n === 'number')
    ? `cubic-bezier(${ease.join(', ')})`
    : 'ease-out'
