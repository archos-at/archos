'use client'

import { useLayoutEffect, useRef, type RefObject } from 'react'
import type { Transition } from 'motion/react'
import { asWebAnimation, motionBase, motionDeliberateMove, motionInstant, useMotionToken } from './index'

export const MORPH_FLOW = 'data-morph-flow'

const TIMING = asWebAnimation(motionDeliberateMove)
const DURATION = TIMING.duration as number

export const morphContentFrom = { opacity: 0, y: -8, filter: 'blur(6px)' }
export const morphContentTo = { opacity: 1, y: 0, filter: 'blur(0px)' }
export const morphContentTransition: Transition = { ...motionDeliberateMove, opacity: motionBase, filter: motionBase }

type Inset = [top: number, right: number, bottom: number, left: number]

const flowBelow = (box: Element): Element[] => {
  const out: Element[] = []
  for (let node: Element | null = box; node && !node.hasAttribute(MORPH_FLOW); node = node.parentElement) {
    if (!node.parentElement) return []
    for (let next = node.nextElementSibling; next; next = next.nextElementSibling) out.push(next)
  }
  return out
}

const shiftOf = (element: Element): number =>
  Number.parseFloat(getComputedStyle(element).translate.split(' ')[1] ?? '') || 0

const clipOf = (element: Element): Inset => {
  const values = /^inset\(([^)]*?)(?: round|\))/.exec(getComputedStyle(element).clipPath)?.[1]
  const [top = 0, right = top, bottom = top, left = right] = (values ?? '').split(' ').map((v) => Number.parseFloat(v) || 0)
  return [top, right, bottom, left]
}

/** A box that opens grows out of its anchor; why and how: design-language.md, "the morph". */
export function useMorph(boxRef: RefObject<HTMLElement | null>, open: boolean, anchor: string): void {
  const transition = useMotionToken(motionDeliberateMove)
  const wasOpen = useRef(open)
  useLayoutEffect(() => {
    const opened = open && !wasOpen.current
    wasOpen.current = open
    const box = boxRef.current
    const from = box?.querySelector(anchor)
    if (!opened || !box || !from || transition === motionInstant || !box.animate) return

    const round = getComputedStyle(box).borderRadius
    const below = flowBelow(box)
    const startedAt = performance.now()
    let running: Animation[] = []
    const play = ([top, right, bottom, left]: Inset, shifts: number[], duration: number) => {
      for (const animation of running) animation.cancel()
      const timing = { ...TIMING, duration }
      running = [
        box.animate(
          [
            { clipPath: `inset(${top}px ${right}px ${bottom}px ${left}px round ${round})` },
            { clipPath: `inset(0px 0px 0px 0px round ${round})` },
          ],
          timing
        ),
        ...below.map((element, i) =>
          element.animate([{ translate: `0 ${shifts[i]}px` }, { translate: '0 0' }], timing)
        ),
      ]
    }

    const boxRect = box.getBoundingClientRect()
    const anchorRect = from.getBoundingClientRect()
    const start: Inset = [
      anchorRect.top - boxRect.top,
      boxRect.right - anchorRect.right,
      boxRect.bottom - anchorRect.bottom,
      anchorRect.left - boxRect.left,
    ]
    const grown = start[0] + start[2]
    play(start, below.map(() => -grown), DURATION)

    if (typeof ResizeObserver === 'undefined') return
    let height = box.offsetHeight
    const observer = new ResizeObserver(() => {
      const grew = box.offsetHeight - height
      height = box.offsetHeight
      const left = DURATION - (performance.now() - startedAt)
      if (grew === 0 || left <= 0) return
      const [top, right, bottom, leftInset] = clipOf(box)
      play([top, right, Math.max(0, bottom + grew), leftInset], below.map((element) => shiftOf(element) - grew), left)
    })
    observer.observe(box)
    const done = window.setTimeout(() => observer.disconnect(), DURATION)
    return () => {
      observer.disconnect()
      window.clearTimeout(done)
    }
  }, [open, boxRef, anchor, transition])
}
