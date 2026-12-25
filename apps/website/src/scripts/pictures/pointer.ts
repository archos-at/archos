import { cursorOf, type Point } from './cursors'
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
  const { all, one, scene } = player
  const cursor = cursorOf(player, 'visitor')
  const element = one('[data-cursor="visitor"]')

  const rest = (target: HTMLElement | null): void => {
    for (const rested of all('[data-under]')) rested.removeAttribute('data-under')
    if (target) target.dataset.under = ''
  }
  const spot = (target: HTMLElement, across: number): Point => {
    const [room, box] = [scene.getBoundingClientRect(), target.getBoundingClientRect()]
    const scale = room.width / scene.offsetWidth
    return [(box.left - room.left + box.width * across) / scale, (box.top - room.top + box.height * 0.6) / scale]
  }
  const over = async (target: HTMLElement, across = 0.5): Promise<void> => {
    rest(null)
    await cursor.go(spot(target, across))
    rest(target)
  }
  return {
    enter: (at) => {
      cursor.place(at)
      element.removeAttribute('data-away')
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
      element.dataset.away = ''
    },
  }
}
