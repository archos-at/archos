'use client'

import { Component, type ReactNode, type RefObject } from 'react'
import type { Transition } from 'motion/react'
import { asWebAnimation, motionBase, motionInstant, useMotionToken } from './index'

interface MovingRowsProps {
  listRef: RefObject<HTMLElement | null>
  order: string
  children?: ReactNode
}

type Places = Map<Element, DOMRect>

class Travel extends Component<MovingRowsProps & { transition: Transition }> {
  private readonly travelling = new WeakMap<Element, Animation>()

  override getSnapshotBeforeUpdate(before: MovingRowsProps): Places | null {
    const list = this.props.listRef.current
    if (!list || before.order === this.props.order || this.props.transition === motionInstant) return null
    const origin = list.getBoundingClientRect()
    return new Map([...list.children].map((row) => [row, placeIn(origin, row)]))
  }

  override componentDidUpdate(_props: unknown, _state: unknown, before: Places | null): void {
    const list = this.props.listRef.current
    if (!before || !list) return
    const origin = list.getBoundingClientRect()
    for (const row of list.children) this.travelling.get(row)?.cancel()
    const moves = [...list.children].flatMap((row) => {
      const from = before.get(row)
      const to = placeIn(origin, row)
      return from && (Math.abs(from.x - to.x) >= 1 || Math.abs(from.y - to.y) >= 1) ? [{ row, x: from.x - to.x, y: from.y - to.y }] : []
    })
    for (const { row, x, y } of moves) {
      if (typeof row.animate !== 'function') return
      this.travelling.set(row, row.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], asWebAnimation(this.props.transition)))
    }
  }

  override render(): ReactNode {
    return this.props.children
  }
}

function placeIn(origin: DOMRect, row: Element): DOMRect {
  const { x, y, width, height } = row.getBoundingClientRect()
  return new DOMRect(x - origin.x, y - origin.y, width, height)
}

/** Lets the rows of a short list travel to their new places when its `order` changes; what comes and goes is `PresentRows`, a whole new order is `TableBody`'s `order`. */
export function MovingRows(props: MovingRowsProps): ReactNode {
  return <Travel {...props} transition={useMotionToken(motionBase)} />
}
