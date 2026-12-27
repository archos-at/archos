import { peeksOf } from '../peeks'
import { toggle, type Player, type Scene } from '../player'
import { cameraOf, type View } from './camera'

const SECTION: View = { at: [700, 400], zoom: 0.375 }
const HEIGHT: View = { at: [700, 370], zoom: 0.432 }

export function directClearance(player: Player, takePart: () => void): Scene {
  const { one, all, wait } = player
  const { peek, isOpen } = peeksOf(player)
  const look = cameraOf(player)
  const place = one('[data-place]')

  const works = (on: boolean): void => toggle(one('[data-working-line]'), on)
  const says = (on: boolean): void => place.setAttribute('aria-pressed', String(on))
  const shows = (on: boolean): void => {
    works(false)
    peek(null)
    look(on ? HEIGHT : SECTION)
    for (const part of ['[data-line]', '[data-place] > .app-mark', '[data-finding]']) toggle(one(part), on)
    says(on)
  }

  place.addEventListener('click', () => {
    const was = place.getAttribute('aria-pressed') === 'true'
    takePart()
    says(!was)
  })
  all('[data-source]').forEach((source, index) => source.addEventListener('click', () => {
    const was = isOpen(index)
    takePart()
    peek(was ? null : index)
  }))
  for (const card of all('[data-peek]')) card.addEventListener('click', takePart)

  return {
    lookMs: 3600,
    finish: () => shows(true),
    reset: () => {
      shows(false)
      works(true)
    },
    story: async () => {
      await wait(1000)
      look(HEIGHT)
      await wait(1100)
      works(false)
      await wait(120)
      toggle(one('[data-finding]'), true)
      toggle(one('[data-line]'), true)
      await wait(700)
      toggle(one('[data-place] > .app-mark'), true)
      await wait(400)
      says(true)
    },
    tour: async () => {
      for (const index of all('[data-source]').keys()) {
        peek(index)
        await wait(2600)
        peek(null)
        await wait(500)
      }
    },
  }
}
