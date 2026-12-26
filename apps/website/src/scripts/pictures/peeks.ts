import { toggle, type Player } from './player'

export interface Peeks {
  /** Opens the passage behind one source and closes the others. */
  peek: (index: number | null) => void
  isOpen: (index: number) => boolean
}

export function peeksOf({ one, all }: Player): Peeks {
  return {
    peek: (index) => {
      for (const card of all('[data-peek]')) toggle(card, card.dataset.peek === String(index))
      for (const chip of all('[data-source], [data-cites]')) {
        chip.setAttribute('aria-expanded', String((chip.dataset.source ?? chip.dataset.cites) === String(index)))
      }
    },
    isOpen: (index) => one(`[data-peek="${index}"]`).hasAttribute('data-on'),
  }
}
