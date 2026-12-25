import { cursorOf, over } from './cursors'
import { peeksOf } from './peeks'
import { toggle, type Player, type Scene } from './player'

const CARDS_MS = 260
const EDGE = 8

export function directSources(player: Player, takePart: () => void): Scene {
  const { one, all, wait, tween, crop } = player
  const hand = cursorOf(player, 'visitor')
  const { peek, isOpen } = peeksOf(player)
  const question = one('[data-question]')
  const line = one('[data-line]')
  const frame = one('.app-window')
  const panel = one('[data-panel]')
  const answer = one('[data-answer]')
  const passing = one('[data-passing]')
  const unused = one('[data-unused]')
  const cards = all('.sources-card[data-source]')
  const parts = all('[data-part]')

  const draw = (share: number): void => line.style.setProperty('--drawn', String(share))
  const works = (on: boolean): void => toggle(one('[data-working-line]'), on)
  const done = (on: boolean): void => toggle(one('[data-done]'), on)
  const cites = (indexes: readonly number[]): void => cards.forEach((card, index) => card.classList.toggle('is-cited', indexes.includes(index)))
  const citedIn = (part: HTMLElement): number[] => [...part.querySelectorAll<HTMLElement>('[data-cites]')].map((number) => Number(number.dataset.cites))
  const opens = (index: number): void => {
    const was = isOpen(index)
    takePart()
    if (!was) opensPassage(index)
  }
  const opensPassage = (index: number): void => {
    const [card, passage] = [cards[index], one(`[data-peek="${index}"]`)]
    const [left] = over(card, frame, [0.5, 0.5])
    const [top, bottom] = [0, 1].map((share) => over(card, frame, [0.5, share])[1])
    passage.style.minHeight = `${bottom - top + 2 * EDGE}px`
    const lowest = answer.offsetTop - passage.offsetHeight - EDGE
    const right = frame.offsetWidth - passage.offsetWidth - (crop === 'wide' ? 24 : EDGE)
    passage.style.setProperty('--peek-left', `${Math.max(crop === 'narrow' ? EDGE : panel.offsetLeft, Math.min(left - passage.offsetWidth / 2, right))}px`)
    const coversHeading = Math.min(top - EDGE, lowest) < over(cards[0], frame, [0, 0])[1] - EDGE
    if (coversHeading) passage.style.minHeight = `${bottom + EDGE - panel.offsetTop}px`
    passage.style.setProperty('--peek-top', `${coversHeading ? panel.offsetTop : Math.min(top - EDGE, lowest)}px`)
    cites([index])
    peek(index)
  }
  const looksUp = async (index: number): Promise<void> => {
    hand.place(over(answer, frame, [0.9, 1.25]))
    hand.away(false)
    if (crop !== 'narrow') {
      await hand.go(over(one(`[data-cites="${index}"]`), frame, [0.5, 0.6]))
      cites([index])
      await wait(400)
      await hand.press()
    }
    opensPassage(index)
    if (crop !== 'narrow') await hand.go(over(answer, frame, [0.7, 1.15]))
    await wait(2600)
    peek(null)
    cites([])
    hand.away(true)
  }
  for (const card of cards) card.addEventListener('click', () => opens(Number(card.dataset.source)))
  for (const number of all('[data-cites]')) {
    const index = Number(number.dataset.cites)
    number.addEventListener('click', () => opens(index))
    number.addEventListener('pointerenter', () => cards[index].classList.add('is-cited'))
    number.addEventListener('pointerleave', () => cards[index].classList.toggle('is-cited', isOpen(index)))
  }
  for (const passage of all('[data-peek]')) passage.addEventListener('click', () => opens(Number(passage.dataset.peek)))

  const calm = (): void => {
    hand.away(true)
    works(false)
    cites([])
    peek(null)
    toggle(passing, false)
  }
  const shows = (on: boolean): void => {
    for (const shown of [question, panel, unused, answer, ...cards, ...parts]) toggle(shown, on)
    done(on)
    draw(on ? 1 : 0)
  }

  return {
    lookMs: 2800,
    finish: () => {
      calm()
      shows(true)
    },
    reset: () => {
      calm()
      shows(false)
    },
    leave: async () => {
      calm()
      shows(false)
      await wait(400)
    },
    story: async () => {
      toggle(question, true)
      await wait(600)
      toggle(panel, true)
      works(true)
      await wait(500)
      await Promise.all([
        tween(cards.length * CARDS_MS + 500, (share) => draw(1 - (1 - share) ** 2)),
        (async () => {
          for (const card of [...cards, passing]) {
            await wait(CARDS_MS)
            toggle(card, true)
          }
        })(),
      ])
      await wait(700)
      works(false)
      done(true)
      toggle(passing, false)
      await wait(180)
      toggle(unused, true)
      toggle(answer, true)
      for (const part of parts) {
        toggle(part, true)
        if (citedIn(part).length === 0) continue
        cites(citedIn(part))
        await wait(1200)
      }
      cites([])
      await wait(900)
      await looksUp(3)
      await wait(3000)
    },
  }
}
