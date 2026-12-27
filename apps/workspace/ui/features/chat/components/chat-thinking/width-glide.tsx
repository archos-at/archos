import { type FC, type ReactNode, useLayoutEffect, useRef } from 'react'
import type { Transition } from 'motion/react'
import { cssEasing } from './roll-motion'

const isLeaving = (node: Element) => getComputedStyle(node).position === 'absolute'

const boxes = (element: Element): Element[] =>
  getComputedStyle(element).display === 'contents' ? [...element.children].flatMap(boxes) : [element]

const following = (box: Element): Element[] => {
  const scope = box.closest('button') ?? box.parentElement
  const out: Element[] = []
  for (let node: Element | null = box; node && node !== scope; node = node.parentElement) {
    for (let next = node.nextElementSibling; next; next = next.nextElementSibling) out.push(...boxes(next))
  }
  return out.filter((element) => !isLeaving(element))
}

const hiddenRight = (element: Element): number => {
  const values = /inset\(([^)]*?)(?: round|\))/.exec(getComputedStyle(element).clipPath)?.[1]?.split(' ') ?? []
  return Number.parseFloat(values[1] ?? values[0] ?? '') || 0
}

/** Takes its content's new width at once when `glideKey` changes and uncovers
 *  it with a clip, while what follows slides from where it stood. */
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
    const hidden = midGlide ? hiddenRight(element) : 0
    for (const animation of running.current) animation.cancel()
    running.current = []
    const width = element.getBoundingClientRect().width
    const previous = lastWidth.current === null ? null : lastWidth.current - hidden
    lastWidth.current = width
    const duration = (transition.duration ?? 0) * 1000
    if (previous === null || Math.abs(previous - width) < 0.5 || duration === 0 || !element.animate)
      return
    const timing = { duration, easing: cssEasing(transition.ease) }
    const grew = width - previous
    running.current = [
      element.animate([{ clipPath: `inset(0px ${grew}px 0px 0px)` }, { clipPath: 'inset(0px 0px 0px 0px)' }], timing),
      ...following(element).map((part) =>
        part.animate([{ translate: `${-grew}px 0px` }, { translate: '0px 0px' }], { ...timing, composite: 'add' })
      ),
    ]
  }, [glideKey, transition])
  return (
    <span ref={box} className={className}>
      {children}
    </span>
  )
}
