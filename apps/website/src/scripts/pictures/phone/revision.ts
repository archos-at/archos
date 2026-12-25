import { toggle, type Player, type Scene } from '../player'
import { cameraOf, type View } from './camera'

const ALL: View = { at: [640, 818], zoom: 0.4 }
const CLOSE: readonly View[] = [
  { at: [560, 600], zoom: 0.62 },
  { at: [640, 830], zoom: 0.62 },
  { at: [800, 1010], zoom: 0.62 },
]
const GLIDE_MS = 1000

export function directRevision(player: Player, takePart: () => void): Scene {
  const { one, all, wait } = player
  const look = cameraOf(player)
  const [rows, places] = [all('[data-shows]'), all('[data-place]')]

  const works = (on: boolean): void => toggle(one('[data-working-line]'), on)
  const show = (index: number | null): void => {
    look(index === null ? ALL : CLOSE[index])
    for (const list of [rows, places]) list.forEach((each, at) => each.setAttribute('aria-pressed', String(at === index)))
    one('[data-stage]').toggleAttribute('data-close', index !== null)
  }
  const found = (index: number, on: boolean): void => {
    for (const part of [rows[index], one(`[data-new="${index}"]`), one(`[data-place="${index}"] > .app-mark`)]) toggle(part, on)
  }
  const compares = (on: boolean): void => {
    for (const part of ['[data-dropped]', '[data-legend]']) toggle(one(part), on)
  }
  const shows = (on: boolean): void => {
    compares(on)
    works(false)
    show(null)
    for (const index of rows.keys()) found(index, on)
  }

  for (const list of [rows, places]) {
    list.forEach((each, index) => each.addEventListener('click', () => {
      const was = each.getAttribute('aria-pressed') === 'true'
      takePart()
      show(was ? null : index)
    }))
  }

  return {
    lookMs: 3200,
    finish: () => shows(true),
    reset: () => {
      shows(false)
      works(true)
    },
    story: async () => {
      await wait(1300)
      works(false)
      compares(true)
      await wait(120)
      for (const index of rows.keys()) {
        found(index, true)
        await wait(700)
      }
    },
    tour: async () => {
      for (const index of rows.keys()) {
        show(index)
        await wait(GLIDE_MS + 2200)
      }
      show(null)
      await wait(GLIDE_MS)
    },
  }
}
