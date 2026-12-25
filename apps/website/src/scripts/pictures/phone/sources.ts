import { toggle, type Player, type Scene } from '../player'

const READ_MS = 2800

export function directSources(player: Player, takePart: () => void): Scene {
  const { one, all, wait } = player
  const [numbers, passages, parts] = [all('[data-shows]'), all('[data-passage]'), all('[data-part]')]

  const works = (on: boolean): void => toggle(one('[data-working-line]'), on)
  const show = (index: number | null): void => {
    numbers.forEach((number, at) => number.setAttribute('aria-pressed', String(at === index)))
    passages.forEach((passage, at) => {
      toggle(passage, at === index)
      passage.tabIndex = at === index ? 0 : -1
    })
  }
  const shows = (on: boolean): void => {
    works(false)
    toggle(one('[data-question]'), true)
    for (const part of parts) toggle(part, on)
    show(on ? 0 : null)
  }

  const picks = (index: number): void => {
    takePart()
    show(index)
  }
  numbers.forEach((number, index) => number.addEventListener('click', () => picks(index)))
  passages.forEach((passage, index) => passage.addEventListener('click', () => picks((index + 1) % passages.length)))

  return {
    lookMs: 3200,
    finish: () => shows(true),
    reset: () => {
      shows(false)
      works(true)
    },
    story: async () => {
      await wait(1200)
      works(false)
      await wait(120)
      for (const part of parts) {
        toggle(part, true)
        for (const number of part.querySelectorAll<HTMLElement>('[data-shows]')) {
          await wait(300)
          show(Number(number.dataset.shows))
          await wait(READ_MS)
        }
      }
    },
    tour: async () => {
      for (const index of passages.keys()) {
        show(index)
        await wait(READ_MS)
      }
    },
  }
}
