'use client'

import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { flushSync } from 'react-dom'

const GAP_PX = 6
const REST_ROOM_PX = 44

/** How many of the chips stand whole in a line, keeping room for the rest's count when not all of them do. The first always stands. */
export function chipsThatFit(widths: readonly number[], room: number): number {
  const endOf = (count: number): number =>
    widths.slice(0, count).reduce((sum, width) => sum + width, 0) + Math.max(0, count - 1) * GAP_PX
  if (endOf(widths.length) <= room) return widths.length
  let count = 1
  while (count < widths.length && endOf(count + 1) + GAP_PX + REST_ROOM_PX <= room) count += 1
  return count
}

interface WholeChipsLineProps {
  label: string
  standing: number
  onStanding: (standing: number) => void
  chips: ReactNode
  rest: ReactNode
}

/** One line of chips in which none is cut: those without room leave the line to the rest's count. */
export function WholeChipsLine({ label, standing, onStanding, chips, rest }: WholeChipsLineProps) {
  const line = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const lineNode = line.current
    const listNode = list.current
    if (!lineNode || !listNode || typeof ResizeObserver === 'undefined') return
    const items = [...listNode.children].filter((item) => item instanceof HTMLElement)
    const measure = (): void => {
      if (lineNode.clientWidth === 0) return
      const fitting = chipsThatFit(items.map((item) => item.offsetWidth), lineNode.clientWidth)
      onStanding(fitting === items.length ? Number.POSITIVE_INFINITY : fitting)
    }
    measure()
    const observer = new ResizeObserver(() => flushSync(measure))
    for (const node of [lineNode, ...items]) observer.observe(node)
    return () => observer.disconnect()
  }, [chips, standing, onStanding])

  return (
    <div ref={line} className="phone:hidden relative flex min-w-0 flex-1 items-center gap-1.5 pointer-coarse:py-1.5">
      <div ref={list} role="list" aria-label={label} className="contents">
        {chips}
      </div>
      {rest}
    </div>
  )
}
