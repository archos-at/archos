import { toggle, type Player, type Scene } from '../player'
import { cameraOf, type View } from './camera'
import { asksAgain, chatOf } from './chat'

const ALL: View = { at: [660, 735], zoom: 0.36 }
const CLOSE: readonly View[] = [
  { at: [560, 600], zoom: 0.62 },
  { at: [640, 830], zoom: 0.62 },
  { at: [800, 1010], zoom: 0.62 },
]
const GLIDE_MS = 1000
const ASKED_FOR = 1

export function directRevision(player: Player, takePart: () => void): Scene {
  const { one, all, wait } = player
  const look = cameraOf(player)
  const [rows, places, leads] = [all('[data-shows]'), all('[data-place]'), all('[data-lead]')]

  const chat = chatOf(player)

  const works = (on: boolean): void => {
    if (on) toggle(one('[data-agent]'), true)
    toggle(one('[data-working-line]'), on)
  }
  const answers = (index: number | null): void => leads.forEach((lead, at) => toggle(lead, at === index))
  const show = (index: number | null): void => {
    look(index === null ? ALL : CLOSE[index])
    for (const list of [rows, places]) list.forEach((each, at) => each.setAttribute('aria-pressed', String(at === index)))
    one('[data-stage]').toggleAttribute('data-close', index !== null)
  }
  const found = (index: number, on: boolean): void => {
    for (const part of [rows[index], one(`[data-new="${index}"]`), one(`[data-place="${index}"] > .app-mark`)]) toggle(part, on)
  }
  const compares = (on: boolean): void => {
    answers(on ? 0 : null)
    for (const part of ['[data-stage]', '[data-dropped]', '[data-legend]']) toggle(one(part), on)
  }
  const shows = (on: boolean): void => {
    chat.rest()
    chat.stands(on ? 0 : null)
    toggle(one('[data-agent]'), on)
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

  const reset = (): void => shows(false)
  const story = async (): Promise<void> => {
    await chat.sends(0)
    works(true)
    await wait(1300)
    works(false)
    compares(true)
    await wait(500)
    for (const index of rows.keys()) {
      found(index, true)
      await wait(600)
    }
  }
  asksAgain(player, () => {
    takePart()
    reset()
    return story()
  })

  return {
    lookMs: 2400,
    finish: () => shows(true),
    reset,
    story,
    tour: async () => {
      await chat.sends(ASKED_FOR, () => answers(null))
      answers(ASKED_FOR)
      show(ASKED_FOR)
      await wait(GLIDE_MS + 2600)
      chat.stands(0)
      answers(0)
      show(null)
      await wait(GLIDE_MS + 1200)
    },
  }
}
