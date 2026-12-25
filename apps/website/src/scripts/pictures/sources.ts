import { cursorOf, over } from './cursors'
import { peeksOf } from './peeks'
import { say, toggle, type Player, type Scene } from './player'

const PEEK_WIDTH = 268
const CARDS_MS = 170

export function directSources(player: Player, takePart: () => void): Scene {
  const { one, all, wait, tween, speak, crop } = player
  const hand = cursorOf(player, 'visitor')
  const { peek, isOpen } = peeksOf(player)
  const question = one('[data-question]')
  const asked = question.dataset.text ?? ''
  const line = one('[data-line]')
  const frame = one('.app-window')
  const cards = all('.sources-card')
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
    const holder = card.offsetParent as HTMLElement
    const middle = holder.offsetLeft + card.offsetLeft + card.offsetWidth / 2
    const top = holder.offsetTop + card.offsetTop + card.offsetHeight / 2 - passage.offsetHeight / 2
    passage.style.setProperty('--peek-left', `${Math.max(10, Math.min(middle - PEEK_WIDTH / 2, frame.offsetWidth - PEEK_WIDTH - 24))}px`)
    passage.style.setProperty('--peek-top', `${Math.max(10, Math.min(top, frame.offsetHeight - passage.offsetHeight - 24))}px`)
    cites([index])
    peek(index)
  }
  const looksUp = async (index: number): Promise<void> => {
    const answer = one('.sources-answer')
    hand.place(over(answer, frame, [0.86, 1.5]))
    hand.away(false)
    if (crop !== 'narrow') {
      await hand.go(over(one(`[data-cites="${index}"]`), frame, [0.5, 0.6]))
      cites([index])
      await wait(400)
      await hand.press()
    }
    opensPassage(index)
    if (crop !== 'narrow') await hand.go(over(answer, frame, [0.62, 1.4]))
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

  return {
    finish: () => {
      hand.away(true)
      say(question, asked)
      works(false)
      done(true)
      draw(1)
      cites([])
      peek(null)
      for (const shown of [...cards, ...parts]) toggle(shown, true)
    },
    reset: () => {
      hand.away(true)
      question.replaceChildren()
      works(false)
      done(false)
      draw(0)
      cites([])
      peek(null)
      for (const shown of [...cards, ...parts]) toggle(shown, false)
    },
    leave: async () => {
      peek(null)
      cites([])
      for (const part of parts) toggle(part, false)
      await wait(200)
      for (const card of [...cards].reverse()) {
        toggle(card, false)
        await wait(60)
      }
      await tween(350, (share) => draw(1 - share))
      done(false)
      await wait(250)
    },
    story: async () => {
      await wait(200)
      await speak(question, asked)
      await wait(400)
      works(true)
      await wait(600)
      await Promise.all([
        tween(cards.length * CARDS_MS + 500, (share) => draw(1 - (1 - share) ** 2)),
        (async () => {
          for (const card of cards) {
            await wait(CARDS_MS)
            toggle(card, true)
          }
        })(),
      ])
      await wait(700)
      works(false)
      done(true)
      await wait(400)
      for (const part of parts) {
        toggle(part, true)
        if (citedIn(part).length === 0) continue
        cites(citedIn(part))
        await wait(1100)
      }
      cites([])
      await wait(900)
      await looksUp(2)
      await wait(4500)
    },
  }
}
