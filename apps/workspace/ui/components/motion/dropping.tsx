'use client'

import { useRef, type ReactNode } from 'react'
import { AnimatePresence } from 'motion/react'
import { motionBase, motionQuickExit } from './index'
import { usePresenceAnimation, type PresenceFrames } from './presence-animation'

const DROP: PresenceFrames = {
  read: (element) => {
    const { opacity, translate } = getComputedStyle(element)
    return { opacity, translate }
  },
  open: () => ({ opacity: 1, translate: '0 0' }),
  closed: () => ({ opacity: 0, translate: '0 -4px' }),
}

const Dropped = ({ children, className }: { children: ReactNode; className?: string }) => {
  const panel = useRef<HTMLDivElement>(null)
  const present = usePresenceAnimation(panel, DROP, motionBase, motionQuickExit)
  return (
    <div ref={panel} inert={!present} className={className}>
      {children}
    </div>
  )
}

/** The place of a list that drops from the field above it: it comes down from the field and goes back up to it. */
export const Dropping = ({ children, className }: { children: ReactNode; className?: string }) => (
  <AnimatePresence initial={false}>
    {children ? (
      <Dropped key="shown" className={className}>
        {children}
      </Dropped>
    ) : null}
  </AnimatePresence>
)
