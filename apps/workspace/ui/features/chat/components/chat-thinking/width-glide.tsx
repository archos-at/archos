import { type FC, type ReactNode, useLayoutEffect, useRef } from 'react'
import type { Transition } from 'motion/react'
import { cssEasing } from './roll-motion'

/** Marks a part that `popLayout` lifts out as it leaves: it rides the glide of a box before it. */
export const RIDES_GLIDE = 'data-rides-glide'

const isLeaving = (node: Element) => getComputedStyle(node).position === 'absolute'
const follows = (box: Element, node: Element) =>
  !box.contains(node) &&
  Boolean(box.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)

/** Opens or closes to its content's new width when `glideKey` changes, so the
 *  parts after it ride along and new words are uncovered, never drawn over. */
export const WidthGlide: FC<{
  glideKey: string
  transition: Transition
  className: string
  children: ReactNode
}> = ({ glideKey, transition, className, children }) => {
  const box = useRef<HTMLSpanElement>(null)
  const lastWidth = useRef<number | null>(null)
  const running = useRef<Animation[]>([])
  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    const midGlide = running.current.some((animation) => animation.playState === 'running')
    const shown = element.getBoundingClientRect().width
    for (const animation of running.current) animation.cancel()
    running.current = []
    const width = element.getBoundingClientRect().width
    const previous = midGlide ? shown : lastWidth.current
    lastWidth.current = width
    const duration = (transition.duration ?? 0) * 1000
    if (previous === null || Math.abs(previous - width) < 0.5 || duration === 0 || !element.animate)
      return
    const timing = { duration, easing: cssEasing(transition.ease) }
    const hold = `${width}px`
    const riders = element.closest('button')?.querySelectorAll(`[${RIDES_GLIDE}]`) ?? []
    running.current = [
      element.animate([{ width: `${previous}px` }, { width: hold }], timing),
      ...[...element.children]
        .filter((child) => !isLeaving(child))
        .map((child) => child.animate([{ minWidth: hold }, { minWidth: hold }], timing)),
      ...[...riders]
        .filter((part) => isLeaving(part) && follows(element, part))
        .map((part) =>
          part.animate(
            [{ transform: 'translateX(0)' }, { transform: `translateX(${width - previous}px)` }],
            {
              ...timing,
              fill: 'forwards',
            }
          )
        ),
    ]
  }, [glideKey, transition])
  return (
    <span ref={box} className={className}>
      {children}
    </span>
  )
}
