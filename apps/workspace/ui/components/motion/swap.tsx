'use client'

import type { ReactNode } from 'react'
import { Check } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { cn } from '@/lib/utils'
import { useIconSwapTransition } from './index'

/** One glyph taking another's place in a control: `name` says which one stands. */
export const GlyphSwap = ({ name, children, className }: { name: string; children: ReactNode; className?: string }) => {
  const swap = useIconSwapTransition()
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.span
        key={name}
        initial={{ opacity: 0, scale: 0.6 }}
        animate={{ opacity: 1, scale: 1, transition: swap.enter }}
        exit={{ opacity: 0, scale: 0.6, transition: swap.exit }}
        className={cn('inline-flex shrink-0', className)}
        aria-hidden="true"
      >
        {children}
      </motion.span>
    </AnimatePresence>
  )
}

/** The glyph of a control that answers a press with a tick: `children` until it is done. */
export const ReceiptGlyph = ({
  done,
  children,
  checkClassName,
  className,
}: {
  done: boolean
  children: ReactNode
  checkClassName?: string
  className?: string
}) => (
  <GlyphSwap name={done ? 'done' : 'idle'} className={className}>
    {done ? <Check className={checkClassName} aria-hidden="true" /> : children}
  </GlyphSwap>
)

const WORD = 'duration-quick col-start-1 row-start-1 transition-[opacity,translate] ease-out motion-reduce:transition-none'

/** The word of a control that answers a press: both keep their room, so the control does not change its width. */
export const ReceiptWord = ({ done, word, doneWord }: { done: boolean; word: ReactNode; doneWord: ReactNode }) => (
  <span className="inline-grid">
    <span aria-hidden={done || undefined} className={cn(WORD, done && '-translate-y-1 opacity-0')}>
      {word}
    </span>
    <span aria-hidden={!done || undefined} className={cn(WORD, !done && 'translate-y-1 opacity-0')}>
      {doneWord}
    </span>
  </span>
)
