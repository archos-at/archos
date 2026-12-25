import { say, toggle, type Player } from './player'

const FOLD_MS = 200
const GLIDE_MS = 260

/** A point on the drawing, in the drawing's own pixels, and the side its words open to. */
export interface Spot {
  at: readonly [x: number, y: number]
  left?: boolean
}

export interface Places {
  /** Puts a place's dot on the drawing, or takes it off. */
  mark: (index: number, on: boolean) => void
  /** Opens one place into its words and folds the others back to their dots. */
  tell: (index: number | null, words?: string) => void
  /** Folds a place, glides its dot to another spot and opens it there. */
  move: (index: number, to: Spot, words?: string) => void
}

export function placesOf({ all }: Player): Places {
  const marks = all('[data-place] > .app-mark')
  const wordsOf = (index: number): HTMLElement => marks[index].querySelector<HTMLElement>(':scope > span > span') as HTMLElement
  const own = marks.map((_, index) => wordsOf(index).textContent ?? '')
  const spots = marks.map(() => '')
  let turn = 0
  let foldedAt = 0

  const stand = (index: number, { at: [x, y], left = false }: Spot): void => {
    const place = marks[index].parentElement as HTMLElement
    place.classList.toggle('is-left', left)
    place.style.setProperty('--at-x', String(x))
    place.style.setProperty('--at-y', String(y))
  }

  const open = (index: number, words: string): void => {
    say(wordsOf(index), words)
    marks[index].dataset.open = ''
  }
  return {
    mark: (index, on) => toggle(marks[index], on),
    tell: (index, words = own[index ?? 0]) => {
      const mine = ++turn
      const wasOpen = index !== null && marks[index].hasAttribute('data-open')
      if (wasOpen && wordsOf(index).textContent === words) return
      for (const mark of marks) mark.removeAttribute('data-open')
      if (index === null) return
      if (!wasOpen) return open(index, words)
      globalThis.setTimeout(() => mine === turn && open(index, words), FOLD_MS)
    },
    move: (index, to, words) => {
      const mine = ++turn
      const now = performance.now()
      if (marks[index].hasAttribute('data-open')) foldedAt = now + FOLD_MS
      marks[index].removeAttribute('data-open')
      const stays = spots[index] === to.at.join()
      const unfold = (): void => {
        if (mine === turn && words !== undefined) open(index, words)
      }
      globalThis.setTimeout(() => {
        if (mine !== turn) return
        spots[index] = to.at.join()
        stand(index, to)
        if (stays) unfold()
        else globalThis.setTimeout(unfold, GLIDE_MS)
      }, Math.max(0, foldedAt - now))
    },
  }
}
