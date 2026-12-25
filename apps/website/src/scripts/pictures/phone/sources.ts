import { asksAgain, chatOf } from './chat'
import { toggle, type Player, type Scene } from '../player'

const READ_MS = 2800

export function directSources(player: Player, takePart: () => void): Scene {
  const { one, all, wait } = player
  const [numbers, passages, parts] = [all('[data-shows]'), all('[data-passage]'), all('[data-part]')]

  const chat = chatOf(player)

  const works = (on: boolean): void => {
    if (on) toggle(one('[data-agent]'), true)
    toggle(one('[data-working-line]'), on)
  }
  const show = (index: number | null): void => {
    numbers.forEach((number, at) => number.setAttribute('aria-pressed', String(at === index)))
    passages.forEach((passage, at) => {
      toggle(passage, at === index)
      passage.tabIndex = at === index ? 0 : -1
    })
  }
  const shows = (on: boolean): void => {
    works(false)
    toggle(one('[data-agent]'), on)
    chat.rest()
    chat.stands(on ? 0 : null)
    for (const part of parts) toggle(part, on)
    show(on ? 0 : null)
  }

  const picks = (index: number): void => {
    takePart()
    show(index)
  }
  numbers.forEach((number, index) => number.addEventListener('click', () => picks(index)))
  passages.forEach((passage, index) => passage.addEventListener('click', () => picks((index + 1) % passages.length)))

  const reset = (): void => shows(false)
  const story = async (): Promise<void> => {
    await chat.sends(0)
    works(true)
    await wait(1200)
    works(false)
    await wait(120)
    for (const part of parts) {
      toggle(part, true)
      await wait(420)
    }
    show(0)
  }
  asksAgain(player, () => {
    takePart()
    reset()
    return story()
  })

  return {
    lookMs: 2600,
    finish: () => shows(true),
    reset,
    story,
    tour: async () => {
      for (const index of [...passages.keys()].slice(1)) {
        show(index)
        await wait(READ_MS)
      }
      show(0)
    },
  }
}
