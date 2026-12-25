import { say, toggle, type Player } from './player'

const FOLD_MS = 170

export interface Places {
  /** Puts a place's dot on the drawing, or takes it off. */
  mark: (index: number, on: boolean) => void
  /** Grows one place into its words and folds the others back to their dots. */
  tell: (index: number | null, words?: string) => void
}

export function placesOf({ all, one }: Player): Places {
  const wordsAt = all('[data-place]').map((place) => place.querySelector<HTMLElement>('[data-words]')?.textContent ?? '')
  let turn = 0

  const widen = (index: number, words: string): void => {
    const place = one(`[data-place="${index}"]`)
    say(one(`[data-place="${index}"] [data-words]`), words)
    place.dataset.wide = ''
  }
  return {
    mark: (index, on) => toggle(one(`[data-place="${index}"]`), on),
    tell: (index, words = wordsAt[index ?? 0]) => {
      const mine = ++turn
      const told = all('[data-place][data-wide]').find((place) => place.dataset.place === String(index))
      if (index !== null && told?.querySelector('[data-words]')?.textContent === words) return
      for (const place of all('[data-place]')) place.removeAttribute('data-wide')
      if (index === null) return
      if (!told) return widen(index, words)
      globalThis.setTimeout(() => mine === turn && widen(index, words), FOLD_MS)
    },
  }
}
