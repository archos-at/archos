'use client'

import { Children, isValidElement, useLayoutEffect, useRef, type ReactElement, type ReactNode } from 'react'
import { AnimatePresence, type Transition } from 'motion/react'
import { Slot } from '@radix-ui/react-slot'
import { marginWithoutRoom } from './height-arrival'
import { motionBase, motionQuickExit } from './index'
import { usePresenceAnimation, type PresenceFrames } from './presence-animation'

const columnGapAround = (element: HTMLElement): number => {
  let parent = element.parentElement
  while (parent && getComputedStyle(parent).display === 'contents') parent = parent.parentElement
  return parent ? Number.parseFloat(getComputedStyle(parent).columnGap) || 0 : 0
}

const row = (element: HTMLElement): Keyframe => {
  const { minHeight, paddingTop, paddingBottom, borderTopWidth, borderBottomWidth, marginBottom, opacity } = getComputedStyle(element)
  const height = `${element.getBoundingClientRect().height}px`
  return { height, minHeight, paddingTop, paddingBottom, borderTopWidth, borderBottomWidth, marginBottom, opacity }
}

const ROW: PresenceFrames = {
  read: row,
  open: (element) => ({ ...row(element), opacity: 1 }),
  closed: (element) => ({
    height: '0px',
    minHeight: '0px',
    paddingTop: '0px',
    paddingBottom: '0px',
    borderTopWidth: '0px',
    borderBottomWidth: '0px',
    marginBottom: `${marginWithoutRoom(element)}px`,
    opacity: 0,
  }),
  throughout: { overflow: 'hidden' },
}

const chip = (element: HTMLElement): Keyframe => {
  const { minWidth, paddingLeft, paddingRight, borderLeftWidth, borderRightWidth, marginRight, opacity } = getComputedStyle(element)
  const width = `${element.getBoundingClientRect().width}px`
  return { width, minWidth, paddingLeft, paddingRight, borderLeftWidth, borderRightWidth, marginRight, opacity }
}

const CHIP: PresenceFrames = {
  read: chip,
  open: (element) => ({ ...chip(element), opacity: 1 }),
  closed: (element) => ({
    width: '0px',
    minWidth: '0px',
    paddingLeft: '0px',
    paddingRight: '0px',
    borderLeftWidth: '0px',
    borderRightWidth: '0px',
    marginRight: `${-columnGapAround(element)}px`,
    opacity: 0,
  }),
  throughout: { overflow: 'hidden', whiteSpace: 'nowrap' },
}

const Present = ({ frames, entrance, children }: { frames: PresenceFrames; entrance: Transition; children: ReactElement }) => {
  const element = useRef<HTMLElement>(null)
  const present = usePresenceAnimation(element, frames, entrance, motionQuickExit)
  useLayoutEffect(() => {
    if (element.current) element.current.inert = !present
  }, [present])
  return <Slot ref={element}>{children}</Slot>
}

const presenceList = (frames: PresenceFrames) =>
  function PresenceList({ children, initial = false }: { children: ReactNode; initial?: boolean }) {
    return (
      <AnimatePresence initial={initial}>
        {Children.toArray(children).map((child) =>
          isValidElement(child) ? (
            <Present key={child.key} frames={frames} entrance={motionBase}>
              {child}
            </Present>
          ) : null
        )}
      </AnimatePresence>
    )
  }

/** The rows of a list a person adds to and takes from: each opens and closes in its own height. A row that is a component hands its `ref` on. With `initial` the first ones open too. */
export const PresentRows = presenceList(ROW)

/** The same for what stands side by side: each opens and closes in its own width. */
export const PresentChips = presenceList(CHIP)
