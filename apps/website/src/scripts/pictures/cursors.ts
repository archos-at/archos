import { say, toggle, type Player } from './player'

export type Point = readonly [x: number, y: number]

/** Slow away, quick across, a long settle: a hand on a mouse, not a machine. */
const hand = (share: number): number => {
  const t = share ** 0.8
  return t * t * t * (t * (t * 6 - 15) + 10)
}
const BOW = 0.06
const PRESS_MS = 130

/** A place inside an element, measured in the scene's own pixels from the frame the cursor moves in. */
export const over = (element: HTMLElement, frame: HTMLElement, [across, down]: Point): Point => {
  const [box, room] = [element.getBoundingClientRect(), frame.getBoundingClientRect()]
  const k = frame.offsetWidth / room.width
  return [(box.left - room.left + box.width * across) * k, (box.top - room.top + box.height * down) * k]
}

export interface Cursor {
  place: (at: Point) => void
  go: (to: Point) => Promise<void>
  press: () => Promise<void>
  says: (text: string | null) => void
  away: (gone: boolean) => void
}

export function cursorOf(player: Player, name: string): Cursor {
  const element = player.one(`[data-cursor="${name}"]`)
  const words = element.querySelector<HTMLElement>('[data-says]')
  let [x, y]: Point = [0, 0]
  const place = ([toX, toY]: Point): void => {
    ;[x, y] = [toX, toY]
    element.style.setProperty('--x', x.toFixed(2))
    element.style.setProperty('--y', y.toFixed(2))
  }
  return {
    place,
    away: (gone) => void element.toggleAttribute('data-away', gone),
    go: ([toX, toY]) => {
      const [fromX, fromY] = [x, y]
      const [dx, dy] = [toX - fromX, toY - fromY]
      const far = Math.hypot(dx, dy)
      if (far < 1) return Promise.resolve()
      return player.tween(Math.min(1300, Math.max(700, 620 + 1.3 * far)), (share) => {
        const along = hand(share)
        const bow = BOW * 4 * along * (1 - along)
        place([fromX + dx * along - dy * bow, fromY + dy * along + dx * bow])
      })
    },
    press: async () => {
      toggle(element, true)
      await player.wait(PRESS_MS)
      toggle(element, false)
      await player.wait(PRESS_MS)
    },
    says: (text) => {
      if (text && words) say(words, text)
      element.toggleAttribute('data-saying', text !== null)
    },
  }
}
