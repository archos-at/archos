import { cursorOf, over } from './cursors'
import { peeksOf } from './peeks'
import { say, toggle, type Player, type Scene } from './player'

const PLAN = [1376, 1656] as const
const MIDDLE_OF_MODULE = [700, 800] as const
const CLOSE = 1.6
const TYPED_MS = 16
const PEEK_WIDTH = 268
const DOT = 12
const AIR = 8

export function directRevision(player: Player, takePart: () => void): Scene {
  const { one, all, wait, crop } = player
  const { peek, isOpen } = peeksOf(player)
  const [pane, sheet, composer, typed] = ['pane', 'sheet', 'composer', 'typed'].map((part) => one(`[data-${part}]`))
  const frame = one('.app-window')
  const hand = cursorOf(player, 'visitor')
  const chat = one('.revision-chat')
  const legend = one('[data-legend]')
  const question = one('[data-question]')
  const words = all('[data-part]')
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
    const [across, down] = [within(x, width, PLAN[0] * k), within(y, height, PLAN[1] * k)]
    sheet.style.transform = `translate(${across}px, ${down}px) scale(${zoom})`
    for (const other of marks) {
      const [dotX, dotY] = dotOf(other, zoom)
      other.toggleAttribute('data-aside', other !== mark && !standsFree(across + dotX, down + dotY))
    }
  }
  const dotOf = (mark: HTMLElement, zoom: number): [number, number] => mark.dataset.mark === '2'
    ? [(mark.offsetLeft + mark.offsetWidth) * zoom + 6 + DOT, (mark.offsetTop + mark.offsetHeight / 2) * zoom]
    : [(mark.offsetLeft + mark.offsetWidth / 2) * zoom, mark.offsetTop * zoom - 5 - DOT]
  const standsFree = (x: number, y: number): boolean => {
    const room = DOT + AIR
    const box = [legend.offsetLeft - (crop === 'narrow' ? 0 : legend.offsetWidth / 2), legend.offsetTop]
    const inside = x > room && y > room && x < pane.offsetWidth - room && y < pane.offsetHeight - room
    return inside && (y < box[1] - room || x < box[0] - room || x > box[0] + legend.offsetWidth + room)
  }
  const looksAround = async (): Promise<void> => {
    const list = one('.revision-list')
    hand.place(over(list, frame, [0.86, 1.5]))
    hand.away(false)
    for (const index of marks.keys()) {
      if (crop !== 'narrow') await hand.go(over(one(`[data-item="${index}"]`), frame, [0.8 - index * 0.05, 0.55]))
      show(index)
      await wait(2100)
    }
    show(null)
    if (crop !== 'narrow') await hand.go(over(list, frame, [0.9, 1.45]))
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
  const compares = (on: boolean): void => {
    toggle(one('[data-legend]'), on)
    toggle(one('[data-dropped]'), on)
  }
  const passage = (chip: HTMLElement): void => {
    const index = Number(chip.dataset.source ?? chip.dataset.cites)
    const was = isOpen(index)
    takePart()
    if (was) return
    const card = one(`[data-peek="${index}"]`)
    const [left, below] = over(chip, chat, [0, 1])
    const fits = below + card.offsetHeight + 16 < chat.offsetHeight
    const above = crop === 'narrow' ? over(one('.revision-list'), chat, [0, 0])[1] : below - chip.offsetHeight - card.offsetHeight - 8
    card.style.setProperty('--peek-top', `${fits ? below + 8 : above}px`)
    card.style.setProperty('--peek-left', `${Math.max(10, Math.min(left, chat.offsetWidth - PEEK_WIDTH - 12))}px`)
    peek(index)
    show(index)
  }

  for (const button of all('[data-shows], [data-mark]')) {
    button.addEventListener('click', () => {
      const was = button.getAttribute('aria-pressed') === 'true'
      takePart()
      show(was ? null : Number(button.dataset.shows ?? button.dataset.mark))
    })
  }
  const comparesAgain = async (): Promise<void> => {
    takePart()
    const plan = (index: number, on: boolean): void => {
      toggle(one(`[data-new="${index}"]`), on)
      toggle(one(`[data-mark="${index}"] > .app-mark`), on)
    }
    for (const index of marks.keys()) plan(index, false)
    toggle(one('[data-dropped]'), false)
    await wait(900)
    toggle(one('[data-dropped]'), true)
    for (const index of marks.keys()) {
      plan(index, true)
      await wait(450)
    }
  }
  one('[data-compare]').addEventListener('click', () => void comparesAgain().catch(() => undefined))
  for (const chip of all('[data-source], [data-cites]')) chip.addEventListener('click', () => passage(chip))
  for (const card of all('[data-peek]')) card.addEventListener('click', () => peek(null))

  const shows = (on: boolean): void => {
    toggle(question, on)
    for (const word of words) toggle(word, on)
    for (const index of marks.keys()) found(index, on)
    compares(on)
    toggle(one('[data-done]'), on)
  }
  const calm = (): void => {
    hand.away(true)
    types(null)
    works(false)
    peek(null)
    show(null)
    chat.removeAttribute('data-leaving')
  }

  return {
    lookMs: 3600,
    finish: () => {
      calm()
      shows(true)
    },
    reset: () => {
      calm()
      shows(false)
    },
    leave: async () => {
      peek(null)
      show(null)
      chat.dataset.leaving = ''
      compares(false)
      for (const index of marks.keys()) {
        toggle(one(`[data-new="${index}"]`), false)
        toggle(one(`[data-mark="${index}"] > .app-mark`), false)
      }
      await wait(450)
    },
    story: async () => {
      const asked = question.textContent ?? ''
      if (crop !== 'narrow') {
        await wait(200)
        for (let count = 1; count <= asked.length; count += 1) {
          types(asked.slice(Math.max(0, count - 52), count))
          await wait(TYPED_MS)
        }
        await wait(200)
      }
      types(null)
      toggle(question, true)
      await wait(200)
      works(true)
      await wait(1100)
      works(false)
      await wait(200)
      compares(true)
      for (const index of marks.keys()) {
        toggle(words[index], true)
        found(index, true)
        await wait(600)
      }
      toggle(one('[data-done]'), true)
      await wait(900)
      await looksAround()
      await wait(2500)
    },
  }
}
