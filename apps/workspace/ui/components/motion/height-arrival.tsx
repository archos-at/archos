'use client'

import { Children, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { cn } from '@/lib/utils'
import { motionDeliberateEntrance, motionInstant, motionQuickExit, useMotionToken } from './index'
import { usePresenceAnimation, type PresenceFrames } from './presence-animation'

const previous = (element: Element): Element | null => element.previousElementSibling
const next = (element: Element): Element | null => element.nextElementSibling

const nearestInFlow = (element: Element, step: (from: Element) => Element | null): Element | null => {
  for (let at = step(element); at; at = step(at)) {
    const { position, display } = getComputedStyle(at)
    if (display !== 'none' && position !== 'absolute' && position !== 'fixed') return at
  }
  return null
}

/** The bottom margin at which a block of no height takes no room: neither its own nor the gap its neighbours keep to it. */
export function marginWithoutRoom(frame: HTMLElement): number {
  const box = frame.getBoundingClientRect()
  const own = getComputedStyle(frame)
  const marginBottom = Number.parseFloat(own.marginBottom) || 0
  const before = nearestInFlow(frame, previous)
  if (before) return marginBottom - Math.max(0, box.top - before.getBoundingClientRect().bottom)
  const marginTop = Number.parseFloat(own.marginTop) || 0
  const after = nearestInFlow(frame, next)
  const gap = after ? Math.max(0, after.getBoundingClientRect().top - box.bottom) : marginBottom
  return marginBottom - gap - marginTop
}

const readRoom = (frame: HTMLElement): Keyframe => {
  const { marginBottom, opacity } = getComputedStyle(frame)
  return { height: `${frame.getBoundingClientRect().height}px`, marginBottom: marginBottom || '0px', opacity: Number(opacity || 1) }
}

const ROOM: PresenceFrames = {
  read: readRoom,
  open: (frame) => ({ ...readRoom(frame), opacity: 1 }),
  closed: (frame) => ({ height: '0px', marginBottom: `${marginWithoutRoom(frame)}px`, opacity: 0 }),
  throughout: { overflow: 'hidden' },
}

export const HeightArrival = ({
  children,
  className,
  testId,
  as: Frame = 'div',
  evenly = false,
  opensByItsContent = false,
}: {
  children: ReactNode
  className?: string
  testId?: string
  as?: 'div' | 'li'
  /** Leaves at the pace it came, so what takes its place elsewhere in the same list keeps the whole at one height. */
  evenly?: boolean
  opensByItsContent?: boolean
}) => {
  const frame = useRef<HTMLDivElement & HTMLLIElement>(null)
  const present = usePresenceAnimation(frame, ROOM, opensByItsContent ? motionInstant : motionDeliberateEntrance, evenly ? motionDeliberateEntrance : motionQuickExit)
  return (
    <Frame ref={frame} data-testid={testId} inert={!present} className={cn('flex flex-col', className)}>
      {children}
    </Frame>
  )
}

/** The place of something that comes and goes: what is put in it opens in its own height, and closes the same way. */
export const Arrival = ({
  children,
  className,
  evenly,
}: {
  children: ReactNode
  className?: string
  evenly?: boolean
}) => (
  <AnimatePresence initial={false}>
    {Children.toArray(children).length > 0 ? (
      <HeightArrival key="shown" className={className} evenly={evenly}>
        {children}
      </HeightArrival>
    ) : null}
  </AnimatePresence>
)

export const HeightExpand = ({
  open,
  instant = false,
  children,
  className,
  testId,
}: {
  open: boolean
  instant?: boolean
  children: ReactNode
  className?: string
  testId?: string
}) => {
  const enter = useMotionToken(motionDeliberateEntrance)
  const [animating, setAnimating] = useState(false)
  return (
    // eslint-disable-next-line grid/motion-vocabulary -- the shared arrival primitive: a mounted block opening below the reading point
    <motion.div
      data-testid={testId}
      data-open={open ? 'true' : 'false'}
      className={cn('flex flex-col', (animating || !open) && 'overflow-hidden', className)}
      initial={false}
      animate={{ height: open ? 'auto' : 0 }}
      transition={instant ? motionInstant : enter}
      onAnimationStart={() => setAnimating(true)}
      onAnimationComplete={() => setAnimating(false)}
    >
      {children}
    </motion.div>
  )
}
