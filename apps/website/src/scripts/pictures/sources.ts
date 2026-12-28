import { cursorOf, over } from './cursors'
import { peeksOf } from './peeks'
import { toggle, type Player, type Scene } from './player'

const GAP = 8
const EDGE = 12
const BLEED = 14
const PAUSE = 48
const LOOKED_UP = [2, 0]

/** Under the line if it fits there, give or take the gap. */
const below = (wanted: number, lowest: number): number | null => (wanted <= lowest + GAP ? Math.min(wanted, lowest) : null)

export function directSources(player: Player, takePart: () => void): Scene {
  const { one, all, wait } = player
  const hand = cursorOf(player, 'visitor')
  const { peek, isOpen } = peeksOf(player)
  const question = one('[data-question]')
  const frame = one('.app-window')
  const answer = one('[data-answer]')
  const foot = one('[data-foot]')
  const more = one('[data-more]')
  const actions = one('[data-actions]')
  const points = all('[data-point]')
  const chips = all('.app-source')
  const numbers = all('[data-cites]')
  const parts = all('[data-part]')

  const works = (on: boolean): void => toggle(one('[data-working-line]'), on)
  const done = (on: boolean): void => toggle(one('[data-done]'), on)
  const lights = (index: number | null): void => {
    for (const mark of [...chips, ...numbers]) mark.classList.toggle('is-lit', (mark.dataset.source ?? mark.dataset.cites) === String(index))
    more.classList.toggle('is-lit', index !== null && chips[index]?.offsetWidth === 0)
  }
  const passage = (index: number, from: HTMLElement): void => {
    const card = one(`[data-peek="${index}"]`)
    const isChip = from.classList.contains('app-source')
    const [left, top] = over(from, frame, [0, 0])
    const [, bottom] = over(from, frame, [0, 1])
    const lowest = frame.offsetHeight - BLEED - card.offsetHeight - GAP / 2
    card.style.setProperty('--peek-left', `${Math.max(EDGE, Math.min(left, frame.offsetWidth - BLEED - card.offsetWidth - PAUSE))}px`)
    card.style.setProperty('--peek-top', `${isChip ? top - card.offsetHeight - GAP : below(bottom + GAP, lowest) ?? top - card.offsetHeight - GAP}px`)
    lights(index)
    peek(index)
  }
  const arrives = (index: number): void => {
    toggle(foot, true)
    toggle(chips[index], true)
    if (index === chips.length - 1) toggle(more, true)
  }
  const looksUp = async (index: number): Promise<void> => {
    const number = numbers[index]
    hand.place(over(answer, frame, [0.86, 0.3]))
    hand.away(false)
    await hand.go(over(number, frame, [0.5, 0.6]))
    lights(index)
    await wait(120)
    await hand.press()
    passage(index, number)
    await wait(3200)
    peek(null)
    lights(null)
    await hand.go(over(answer, frame, [0.86, 0.3]))
    hand.away(true)
  }

  for (const mark of [...chips, ...numbers]) {
    const index = Number(mark.dataset.source ?? mark.dataset.cites)
    mark.addEventListener('click', () => {
      const was = isOpen(index)
      takePart()
      if (!was) passage(index, mark)
    })
    mark.addEventListener('pointerenter', () => lights(index))
    mark.addEventListener('pointerleave', () => lights(chips.findIndex((_, at) => isOpen(at))))
  }
  more.addEventListener('click', () => {
    takePart()
    foot.dataset.all = ''
  })
  for (const card of all('[data-peek]')) card.addEventListener('click', takePart)

  const calm = (): void => {
    hand.away(true)
    works(false)
    peek(null)
    lights(null)
    delete foot.dataset.all
  }
  const shows = (on: boolean): void => {
    toggle(question, true)
    for (const shown of [answer, foot, more, actions, ...points, ...parts, ...chips]) toggle(shown, on)
    done(on)
  }

  return {
    lookMs: 3200,
    finish: () => {
      calm()
      shows(true)
    },
    reset: () => {
      calm()
      shows(false)
      works(true)
    },
    story: async () => {
      await wait(1000)
      toggle(answer, true)
      await wait(350)
      for (const point of points) {
        toggle(point, true)
        for (const part of point.querySelectorAll<HTMLElement>('[data-part]')) {
          toggle(part, true)
          for (const number of part.querySelectorAll<HTMLElement>('[data-cites]')) arrives(Number(number.dataset.cites))
          await wait(380)
        }
        await wait(260)
      }
      works(false)
      done(true)
      toggle(actions, true)
    },
    tour: async () => {
      for (const index of LOOKED_UP) await looksUp(index)
    },
  }
}
