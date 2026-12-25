import { cursorOf, over as inside, type Point } from './cursors'
import type { Player } from './player'

export interface Pointer {
  /** Comes into the picture at one of its own points. */
  enter: (at: Point) => void
  /** Goes to a control and rests on it, a share of its width from its left edge. */
  over: (target: HTMLElement, across?: number) => Promise<void>
  /** Goes there and presses. */
  press: (target: HTMLElement, across?: number) => Promise<void>
  aside: (at: Point) => Promise<void>
  away: () => void
}

/** The visitor's own mouse, played: what it rests on answers as it does under a real one. */
export function pointerOf(player: Player): Pointer {
  const { all, scene } = player
  const cursor = cursorOf(player, 'visitor')

  const rest = (target: HTMLElement | null): void => {
    for (const rested of all('[data-under]')) rested.removeAttribute('data-under')
    if (target) target.dataset.under = ''
  }
  const over = async (target: HTMLElement, across = 0.5): Promise<void> => {
    rest(null)
    await cursor.go(inside(target, scene, [across, 0.6]))
    rest(target)
  }
  return {
    enter: (at) => {
      cursor.place(at)
      cursor.away(false)
    },
    over,
    press: async (target, across) => {
      await over(target, across)
      await cursor.press()
    },
    aside: async (at) => {
      rest(null)
      await cursor.go(at)
    },
    away: () => {
      rest(null)
      cursor.away(true)
    },
  }
}
