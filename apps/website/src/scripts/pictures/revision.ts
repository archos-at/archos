import { cursorOf, over } from './cursors'
import { peeksOf } from './peeks'
import { say, toggle, type Player, type Scene } from './player'

const PLAN = [1376, 1656] as const
const MIDDLE_OF_MODULE = [700, 800] as const
const CLOSE = 1.6
const TYPED_MS = 24

export function directRevision(player: Player, takePart: () => void): Scene {
  const { one, all, wait, speak, crop } = player
  const { peek, isOpen } = peeksOf(player)
  const [pane, sheet, composer, typed, short] = ['pane', 'sheet', 'composer', 'typed', 'short'].map((part) => one(`[data-${part}]`))
  const frame = one('.app-window')
  const hand = cursorOf(player, 'visitor')
  const chat = one('.revision-chat')
  const question = one('[data-question]')
  const summary = short.dataset.text ?? ''
  const marks = all('[data-mark]')

  const show = (index: number | null): void => {
    for (const button of all('[data-shows], [data-mark]')) {
      button.setAttribute('aria-pressed', String((button.dataset.shows ?? button.dataset.mark) === String(index)))
    }
    const [width, height] = [pane.offsetWidth, pane.offsetHeight]
    const k = Math.max(width / PLAN[0], height / PLAN[1])
    sheet.style.width = `${PLAN[0] * k}px`
    const zoom = index === null ? 1 : CLOSE
    const mark = index === null ? null : marks[index]
    const [x, y] = mark
      ? [mark.offsetLeft + mark.offsetWidth / 2, mark.offsetTop + mark.offsetHeight / 2]
      : [MIDDLE_OF_MODULE[0] * k, MIDDLE_OF_MODULE[1] * k]
    const within = (at: number, room: number, size: number): number => Math.min(0, Math.max(room - size * zoom, room / 2 - at * zoom))
    sheet.style.setProperty('--z', String(zoom))
    sheet.style.transform = `translate(${within(x, width, PLAN[0] * k)}px, ${within(y, height, PLAN[1] * k)}px) scale(${zoom})`
  }
  const looksAround = async (): Promise<void> => {
    const list = one('.revision-list')
    hand.place(over(list, frame, [0.86, 1.32]))
    hand.away(false)
    for (const index of marks.keys()) {
      if (crop !== 'narrow') await hand.go(over(one(`[data-item="${index}"]`), frame, [0.72 - index * 0.06, 0.3]))
      show(index)
      await wait(2100)
    }
    show(null)
    if (crop !== 'narrow') await hand.go(over(list, frame, [0.9, 1.28]))
    hand.away(true)
  }
  const works = (on: boolean): void => toggle(one('[data-working-line]'), on)
  const types = (text: string | null): void => {
    composer.toggleAttribute('data-typing', text !== null)
    say(typed, text ?? typed.dataset.placeholder ?? '')
  }
  const found = (index: number, on: boolean): void => {
    toggle(one(`[data-item="${index}"]`), on)
    toggle(one(`[data-new="${index}"]`), on)
    toggle(one(`[data-mark="${index}"] > .app-mark`), on)
  }
  const passage = (index: number): void => {
    const was = isOpen(index)
    takePart()
    if (was) return peek(null)
    const chip = one(`[data-source="${index}"]`)
    const card = one(`[data-peek="${index}"]`)
    const [, below] = over(chip, chat, [0, 1])
    const fits = below + card.offsetHeight + 16 < chat.offsetHeight
    card.style.setProperty('--peek-top', `${fits ? below + 8 : below - chip.offsetHeight - card.offsetHeight - 8}px`)
    peek(index)
    show(Number(chip.closest<HTMLElement>('[data-item]')?.dataset.item))
  }

  for (const button of all('[data-shows], [data-mark]')) {
    button.addEventListener('click', () => {
      const was = button.getAttribute('aria-pressed') === 'true'
      takePart()
      show(was ? null : Number(button.dataset.shows ?? button.dataset.mark))
    })
  }
  for (const chip of all('[data-source]')) chip.addEventListener('click', () => passage(Number(chip.dataset.source)))

  return {
    finish: () => {
      types(null)
      works(false)
      toggle(question, true)
      say(short, summary)
      toggle(short, true)
      marks.forEach((_, index) => found(index, true))
      toggle(one('[data-done]'), true)
      peek(null)
      show(null)
      hand.away(true)
    },
    reset: () => {
      hand.away(true)
      types(null)
      works(false)
      peek(null)
      show(null)
      toggle(question, false)
      toggle(short, false)
      toggle(one('[data-done]'), false)
      marks.forEach((_, index) => found(index, false))
    },
    leave: async () => {
      peek(null)
      show(null)
      await wait(500)
      for (const index of [2, 1, 0]) {
        found(index, false)
        await wait(110)
      }
      toggle(one('[data-done]'), false)
      toggle(short, false)
      toggle(question, false)
      await wait(500)
    },
    story: async () => {
      const asked = question.textContent ?? ''
      if (crop !== 'narrow') {
        await wait(400)
        for (let count = 1; count <= asked.length; count += 1) {
          types(asked.slice(Math.max(0, count - 52), count))
          await wait(TYPED_MS)
        }
        await wait(350)
      }
      types(null)
      toggle(question, true)
      await wait(450)
      works(true)
      await wait(1700)
      works(false)
      toggle(short, true)
      await speak(short, summary)
      await wait(300)
      for (const index of marks.keys()) {
        found(index, true)
        await wait(700)
      }
      toggle(one('[data-done]'), true)
      await wait(900)
      await looksAround()
      await wait(4500)
    },
  }
}
