import { peeksOf } from './peeks'
import { placesOf } from './places'
import { say, toggle, type Player, type Scene } from './player'
import { pointerOf } from './pointer'

const DEVIATION = 0
/** How many of the points are compared once each measure on the section has been read. */
const COMPARED = [
  [1, 4],
  [2, 8],
  [3, 11],
] as const
/** The finished picture stands this much longer before the story starts, so that it can be read. */
const READ_MS = 1600
const TURN_MS = 160

export function directClearance(player: Player, takePart: () => void): Scene {
  const { one, all, wait, crop } = player
  const { peek, isOpen } = peeksOf(player)
  const { mark, tell } = placesOf(player)
  const pointer = pointerOf(player)
  const count = one('[data-count]')
  const [chip] = all('[data-source]')
  const title = one('.clearance-title')
  const row = (index: number): HTMLElement => one(`.clearance-check[data-measure="${index}"]`)

  let settled = false

  const works = (on: boolean): void => toggle(one('[data-working-line]'), on)
  const compared = (points: number): void => say(count, (count.dataset.of ?? '').replace('{count}', String(points)))
  const words = (on: boolean): void => {
    toggle(one('[data-finding]'), on)
    toggle(one('[data-fine]'), on)
    for (const line of all('[data-row]')) toggle(line, on)
  }
  const measure = (shown: number | null): void => {
    for (const line of all('[data-line]')) toggle(line, line.dataset.line === String(shown))
    for (const [index] of COMPARED) mark(index, index === shown)
    for (const button of all('[data-measure]')) button.setAttribute('aria-pressed', String(button.dataset.measure === String(shown)))
    tell(shown)
  }

  for (const button of all('[data-measure]')) {
    button.addEventListener('click', () => {
      const [index, was] = [Number(button.dataset.measure), button.getAttribute('aria-pressed') === 'true']
      takePart()
      peek(null)
      measure(was ? DEVIATION : index)
    })
  }
  for (const place of all('[data-place]')) {
    place.addEventListener('click', () => {
      const [index, was] = [Number(place.dataset.place), place.querySelector('[data-open]') !== null]
      takePart()
      if (!was) measure(index)
      else measure(index === DEVIATION ? null : DEVIATION)
    })
  }
  for (const source of all('[data-source]')) {
    source.addEventListener('click', () => {
      const [index, was] = [Number(source.dataset.source), isOpen(Number(source.dataset.source))]
      takePart()
      measure(DEVIATION)
      peek(was ? null : index)
    })
  }
  for (const card of all('[data-peek]')) {
    card.addEventListener('click', () => {
      takePart()
      peek(null)
      measure(DEVIATION)
    })
  }

  return {
    finish: () => {
      if (settled) return
      settled = true
      pointer.away()
      works(false)
      words(true)
      peek(null)
      mark(DEVIATION, true)
      measure(DEVIATION)
    },
    reset: () => {
      settled = false
      pointer.away()
      works(false)
      words(false)
      peek(null)
      measure(null)
      mark(DEVIATION, false)
      compared(0)
    },
    leave: async () => {
      await wait(READ_MS)
      settled = false
      peek(null)
      measure(null)
      await wait(260)
      mark(DEVIATION, false)
      words(false)
      await wait(200)
    },
    story: async () => {
      works(true)
      await wait(300)
      for (const [index, points] of COMPARED) {
        measure(index)
        await wait(380)
        compared(points)
        toggle(row(index), true)
        await wait(620)
      }
      measure(null)
      await wait(300)
      toggle(one(`[data-line="${DEVIATION}"]`), true)
      await wait(420)
      mark(DEVIATION, true)
      compared(12)
      await wait(420)
      measure(DEVIATION)
      await wait(300)
      works(false)
      await wait(TURN_MS)
      words(true)
      await wait(1900)

      const beside = crop === 'narrow' ? ([300, 180] as const) : ([crop === 'wide' ? 640 : 520, 270] as const)
      pointer.enter(beside)
      await wait(200)
      await pointer.press(chip, 0.6)
      peek(0)
      await wait(2300)
      await pointer.press(chip, 0.6)
      peek(null)
      await wait(250)
      for (const index of [1, 2]) {
        await pointer.press(row(index), 0.55)
        measure(index)
        await wait(1100)
      }
      await pointer.press(title, 0.9)
      measure(DEVIATION)
      await wait(900)
      await pointer.aside(beside)
      pointer.away()
    },
  }
}
