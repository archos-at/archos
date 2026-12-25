import { peeksOf } from './peeks'
import { toggle, type Player, type Scene } from './player'

const DEVIATION = 0

export function directClearance(player: Player, takePart: () => void): Scene {
  const { one, all, wait, tween } = player
  const { peek, isOpen } = peeksOf(player)
  const lines = all('[data-line]')
  const draw = (index: number, share: number): void => lines[index].style.setProperty('--drawn', String(share))
  const label = (index: number, on: boolean): void => toggle(one(`[data-label="${index}"]`), on)
  const works = (on: boolean): void => toggle(one('[data-working-line]'), on)
  const words = (on: boolean): void => {
    toggle(one('[data-finding]'), on)
    toggle(one('[data-fine]'), on)
  }
  const measure = (shown: number | null): void => {
    lines.forEach((_, index) => {
      draw(index, index === shown ? 1 : 0)
      label(index, index === shown)
    })
    for (const button of all('[data-measure]')) button.setAttribute('aria-pressed', String(button.dataset.measure === String(shown)))
  }
  for (const button of all('[data-measure]')) {
    button.addEventListener('click', () => {
      const [index, was] = [Number(button.dataset.measure), button.getAttribute('aria-pressed') === 'true']
      takePart()
      if (index === DEVIATION) return peek(1)
      measure(was ? DEVIATION : index)
    })
  }
  const passage = (index: number): void => {
    const was = isOpen(index)
    takePart()
    if (!was) peek(index)
  }
  for (const chip of all('[data-source]')) chip.addEventListener('click', () => passage(Number(chip.dataset.source)))
  for (const card of all('[data-peek]')) card.addEventListener('click', () => peek(null))

  return {
    finish: () => {
      works(false)
      words(true)
      peek(null)
      measure(DEVIATION)
    },
    reset: () => {
      works(false)
      words(false)
      peek(null)
      measure(null)
    },
    leave: async () => {
      peek(null)
      label(DEVIATION, false)
      await tween(450, (share) => draw(DEVIATION, (1 - share) ** 2))
      words(false)
      await wait(400)
    },
    story: async () => {
      await wait(300)
      works(true)
      await wait(900)
      for (const index of [1, 2, 3]) {
        measure(index)
        await wait(1000)
      }
      measure(null)
      await wait(350)
      await tween(900, (share) => draw(DEVIATION, 1 - (1 - share) ** 3))
      label(DEVIATION, true)
      await wait(500)
      works(false)
      await wait(150)
      words(true)
      await wait(2200)
      peek(0)
      await wait(3200)
      peek(null)
      await wait(3200)
    },
  }
}
