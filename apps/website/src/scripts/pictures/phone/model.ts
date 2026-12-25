import { say, toggle, type Player, type Scene } from '../player'
import { cameraOf, type View } from './camera'

const ROW: View = { at: [1240, 330], zoom: 0.44 }
const MODULE: View = { at: [1212, 330], zoom: 0.68 }
const ON_MODULE = [1236, 238] as const
/** Beside the wall it names, never on it. */
const BESIDE = [[1222, 246], [1384, 196], [1337, 470], [1196, 482]] as const
const [FOLD_MS, MOVE_MS] = [220, 420]

export function directModel(player: Player, takePart: () => void): Scene {
  const { one, all, wait } = player
  const look = cameraOf(player)
  const [place, sides] = [one('[data-place]'), all('[data-shows]')]
  const words = one('[data-place] > .app-mark > span > span')
  const module = words.textContent ?? ''
  let turn = 0

  const works = (on: boolean): void => toggle(one('[data-working-line]'), on)
  const says = (on: boolean): void => place.setAttribute('aria-pressed', String(on))
  const stand = ([x, y]: readonly [number, number], text: string): void => {
    place.style.setProperty('--x', String(x))
    place.style.setProperty('--y', String(y))
    say(words, text)
  }
  /** The pill folds to its dot, the dot moves, the pill opens again. */
  const show = (index: number | null): void => {
    const mine = ++turn
    sides.forEach((side, at) => side.setAttribute('aria-pressed', String(at === index)))
    all('[data-wall-shape]').forEach((shape, at) => toggle(shape, at === index))
    says(false)
    const later = (ms: number, step: () => void): void => void globalThis.setTimeout(() => mine === turn && step(), ms)
    later(FOLD_MS, () => stand(index === null ? ON_MODULE : BESIDE[index], index === null ? module : sides[index].dataset.words ?? ''))
    later(FOLD_MS + MOVE_MS, () => says(true))
  }
  const shows = (on: boolean): void => {
    turn += 1
    works(false)
    look(on ? MODULE : ROW)
    for (const side of sides) side.setAttribute('aria-pressed', 'false')
    for (const shape of all('[data-wall-shape]')) toggle(shape, false)
    stand(ON_MODULE, module)
    for (const part of ['[data-marked]', '[data-place] > .app-mark', '[data-finding]']) toggle(one(part), on)
    says(on)
  }
  const isWhole = (): boolean => one('[data-finding]').hasAttribute('data-on')

  sides.forEach((side, index) => side.addEventListener('click', () => {
    const was = side.getAttribute('aria-pressed') === 'true'
    takePart()
    show(was ? null : index)
  }))
  place.addEventListener('click', () => {
    takePart()
    show(null)
  })

  return {
    lookMs: 3200,
    finish: () => {
      if (!isWhole()) shows(true)
    },
    reset: () => shows(false),
    leave: async () => {
      shows(false)
      await wait(1100)
    },
    story: async () => {
      works(true)
      await wait(1200)
      look(MODULE)
      await wait(1000)
      toggle(one('[data-marked]'), true)
      await wait(500)
      toggle(one('[data-place] > .app-mark'), true)
      await wait(400)
      works(false)
      says(true)
      await wait(250)
      toggle(one('[data-finding]'), true)
      await wait(2600)
      for (const index of sides.keys()) {
        show(index)
        await wait(2000)
      }
      show(null)
      await wait(900)
    },
  }
}
